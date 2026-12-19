import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("companion token sheet sync", () => {
  let db: typeof import("../src/server/db").db;
  let sync: typeof import("../src/server/companionSync");
  let tempDir: string;
  const campaignId = "campaign_companion_sync";
  const userId = "user_companion_sync";

  const companions = (hpCurrent: number | null) => [
    {
      id: "comp_wolf",
      name: "Wolf",
      kind: "animal",
      level: 3,
      hpCurrent,
      hpMax: 30,
      ac: 18,
      monsterId: null,
      notes: "",
    },
  ];

  const insertToken = (id: string, sceneId: string, hpCurrent: number) => {
    db.prepare(
      `INSERT INTO tokens (id, scene_id, name, companion_id, owner_id, x, y, hp_current, hp_max, ac, updated_at, created_at)
       VALUES (?, ?, 'Wolf', 'comp_wolf', ?, 50, 50, ?, 30, 18, 1, 1)`
    ).run(id, sceneId, userId, hpCurrent);
  };
  const tokenRow = (id: string) =>
    db.prepare("SELECT * FROM tokens WHERE id = ?").get(id) as import("../src/server/db").TokenRow;
  const sheet = () => {
    const row = db
      .prepare("SELECT data, revision FROM characters WHERE id = 'char_ranger'")
      .get() as {
      data: string;
      revision: number;
    };
    return { draft: JSON.parse(row.data), revision: row.revision };
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-companion-sync-"));
    process.env.DATABASE_PATH = path.join(tempDir, "companion-sync.db");
    process.env.DATA_DIR = tempDir;
    ({ db } = await import("../src/server/db"));
    sync = await import("../src/server/companionSync");
    const ts = Date.now();
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(userId, "companion_sync", "Ranger Player", "unused", ts);
    db.prepare(
      `INSERT INTO campaigns (id, name, description, gm_id, invite_code, ruleset, created_at, updated_at, last_played_at)
       VALUES (?, 'Companion Sync', '', ?, 'COMP1', 'core', ?, ?, ?)`
    ).run(campaignId, userId, ts, ts, ts);
    for (const sceneId of ["scene_a", "scene_b"]) {
      db.prepare(
        `INSERT INTO scenes (id, campaign_id, name, width, height, grid_size, fog_enabled, fog_revealed, created_at, updated_at)
         VALUES (?, ?, ?, 1000, 1000, 50, 0, '[]', ?, ?)`
      ).run(sceneId, campaignId, sceneId, ts, ts);
    }
    db.prepare(
      `INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at)
       VALUES ('char_ranger', ?, ?, 'Ranger', ?, NULL, ?, ?)`
    ).run(
      userId,
      campaignId,
      JSON.stringify({ name: "Ranger", companions: companions(30) }),
      ts,
      ts
    );
    insertToken("tok_wolf_a", "scene_a", 30);
    insertToken("tok_wolf_b", "scene_b", 30);
  });

  afterAll(() => {
    delete process.env.DATABASE_PATH;
    delete process.env.DATA_DIR;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // The SQLite handle can keep the temp file open on Windows.
    }
  });

  it("writes table damage back to the roster and the companion's other tokens", () => {
    db.prepare("UPDATE tokens SET hp_current = 12 WHERE id = 'tok_wolf_a'").run();
    const before = sheet().revision;
    const result = sync.writeCompanionHpFromToken(campaignId, tokenRow("tok_wolf_a"));
    expect(result).not.toBeNull();
    expect(result!.before.revision).toBe(before);
    expect(result!.siblings.map((row) => row.id)).toEqual(["tok_wolf_b"]);
    const after = sheet();
    expect(after.revision).toBe(before + 1);
    expect(after.draft.companions[0].hpCurrent).toBe(12);
    expect(tokenRow("tok_wolf_b").hp_current).toBe(12);
  });

  it("does nothing when the roster already matches the token", () => {
    const before = sheet().revision;
    expect(sync.writeCompanionHpFromToken(campaignId, tokenRow("tok_wolf_a"))).toBeNull();
    expect(sheet().revision).toBe(before);
  });

  it("clamps to max HP and can leave sibling tokens to the caller", () => {
    db.prepare("UPDATE tokens SET hp_current = 99 WHERE id = 'tok_wolf_a'").run();
    const result = sync.writeCompanionHpFromToken(campaignId, tokenRow("tok_wolf_a"), {
      updateSiblings: false,
    });
    expect(result?.siblings).toEqual([]);
    expect(sheet().draft.companions[0].hpCurrent).toBe(30);
    expect(tokenRow("tok_wolf_b").hp_current).toBe(12);
  });

  it("ignores tokens that are not linked companions", () => {
    const row = { ...tokenRow("tok_wolf_a"), companion_id: null };
    expect(sync.writeCompanionHpFromToken(campaignId, row)).toBeNull();
  });

  it("fills blank companion stats and size from the linked statblock", async () => {
    const { monsters } = await import("../src/server/compendium");
    const large = monsters.find((monster) => monster.sizeCells === 2 && monster.hp > 0);
    expect(large).toBeTruthy();
    const stats = sync.companionTokenStats({
      hpMax: null,
      hpCurrent: null,
      ac: null,
      monsterId: large!.id,
    });
    expect(stats).toEqual({ hpMax: large!.hp, hpCurrent: large!.hp, ac: large!.ac, size: 2 });
    expect(
      sync.companionTokenStats({ hpMax: 20, hpCurrent: 25, ac: 15, monsterId: large!.id })
    ).toMatchObject({ hpMax: 20, hpCurrent: 20, ac: 15, size: 2 });
    expect(
      sync.companionTokenStats({ hpMax: null, hpCurrent: 5, ac: null, monsterId: null })
    ).toEqual({ hpMax: null, hpCurrent: 5, ac: null, size: 1 });
  });
});
