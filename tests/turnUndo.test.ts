import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("turn undo snapshot storage", () => {
  let db: typeof import("../src/server/db").db;
  let tempDir: string;
  const campaignId = "campaign_turn_undo";

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-turn-undo-"));
    process.env.DATABASE_PATH = path.join(tempDir, "turn-undo.db");
    process.env.DATA_DIR = tempDir;

    const [{ db: database }] = await Promise.all([import("../src/server/db")]);
    db = database;
    const timestamp = Date.now();
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("user_turn_undo", "turn_undo", "Turn Undo GM", "unused", timestamp);
    db.prepare(
      `INSERT INTO campaigns (id, name, description, gm_id, invite_code, ruleset, created_at, updated_at, last_played_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      campaignId,
      "Turn Undo Test",
      "",
      "user_turn_undo",
      "UNDO1",
      "core",
      timestamp,
      timestamp,
      timestamp
    );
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

  it("round-trips a snapshot and keeps only the latest step", async () => {
    const { saveTurnUndo, loadTurnUndo } = await import("../src/server/turnUndo");
    expect(loadTurnUndo(campaignId)).toBeNull();

    saveTurnUndo(campaignId, {
      createdAt: 100,
      kind: "turn",
      label: "Aria",
      round: 2,
      turnIndex: 1,
      activeEntryId: "init_one",
      pendingStart: {
        init_one: null,
        init_two: {
          kind: "dying",
          characterId: "char_one",
          tokenId: "token_one",
          heroPoints: 1,
          recoveryDc: 12,
        },
      },
      tokens: [
        {
          id: "token_one",
          hpMax: 20,
          hpCurrent: 14,
          ac: 18,
          conditions: '[{"name":"Frightened","value":2}]',
          turnEffects: "{}",
        },
      ],
      characters: [{ id: "char_one", tokenId: "token_one", data: '{"name":"Aria"}' }],
      templates: [{ sceneId: "scene_one", templates: [] }],
    });

    expect(loadTurnUndo(campaignId)).toMatchObject({
      kind: "turn",
      label: "Aria",
      round: 2,
      turnIndex: 1,
      activeEntryId: "init_one",
      tokens: [{ id: "token_one", hpCurrent: 14 }],
      characters: [{ id: "char_one", tokenId: "token_one" }],
    });

    saveTurnUndo(campaignId, {
      createdAt: 200,
      kind: "round",
      label: "round 2",
      round: 2,
      turnIndex: 0,
      pendingStart: {},
      tokens: [],
      characters: [],
      templates: [],
    });

    expect(loadTurnUndo(campaignId)).toMatchObject({
      createdAt: 200,
      kind: "round",
      label: "round 2",
      round: 2,
      turnIndex: 0,
    });
  });

  it("stamps the post-automation row versions for the stale-edit guard", async () => {
    const { saveTurnUndo, loadTurnUndo, stampTurnUndo } = await import("../src/server/turnUndo");
    db.prepare(
      `INSERT INTO scenes (id, campaign_id, name, width, height, grid_size, fog_enabled, fog_revealed, created_at, updated_at)
       VALUES ('scene_stamp', ?, 'Stamp scene', 1600, 1000, 70, 1, '[]', 1, 1)`
    ).run(campaignId);
    db.prepare(
      `INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at)
       VALUES ('char_stamp', 'user_turn_undo', ?, 'Aria', '{"name":"Aria"}', NULL, 1, 1)`
    ).run(campaignId);
    db.prepare(
      `INSERT INTO tokens (id, scene_id, name, character_id, x, y, hp_current, hp_max, ac, updated_at, created_at)
       VALUES ('token_stamp', 'scene_stamp', 'Aria', 'char_stamp', 10, 10, 20, 20, 18, 1234, 1)`
    ).run();

    saveTurnUndo(campaignId, {
      createdAt: 400,
      kind: "turn",
      label: "Aria",
      round: 1,
      turnIndex: 0,
      pendingStart: {},
      tokens: [
        {
          id: "token_stamp",
          hpMax: 20,
          hpCurrent: 20,
          ac: 18,
          conditions: "[]",
          turnEffects: "{}",
        },
      ],
      characters: [{ id: "char_stamp", tokenId: "token_stamp", data: '{"name":"Aria"}' }],
      templates: [],
    });
    stampTurnUndo(campaignId);

    expect(loadTurnUndo(campaignId)).toMatchObject({
      tokens: [{ id: "token_stamp", updatedAt: 1234 }],
      characters: [{ id: "char_stamp", revision: 1 }],
    });

    db.prepare("UPDATE tokens SET updated_at = 9999 WHERE id = 'token_stamp'").run();
    db.prepare("UPDATE characters SET revision = 2 WHERE id = 'char_stamp'").run();
    expect(loadTurnUndo(campaignId)).toMatchObject({
      tokens: [{ id: "token_stamp", updatedAt: 1234 }],
      characters: [{ id: "char_stamp", revision: 1 }],
    });
  });

  it("rejects corrupt JSON instead of throwing during a table broadcast", async () => {
    const { loadTurnUndo } = await import("../src/server/turnUndo");
    db.prepare(
      "INSERT OR REPLACE INTO turn_undo (campaign_id, snapshot, created_at) VALUES (?, ?, ?)"
    ).run(campaignId, "{not json", 1);
    expect(loadTurnUndo(campaignId)).toBeNull();

    db.prepare(
      "INSERT OR REPLACE INTO turn_undo (campaign_id, snapshot, created_at) VALUES (?, ?, ?)"
    ).run(campaignId, JSON.stringify({ round: 1, turnIndex: 0 }), 1);
    expect(loadTurnUndo(campaignId)).toBeNull();
  });

  it("clears explicitly and cascades when the campaign is deleted", async () => {
    const { saveTurnUndo, loadTurnUndo, clearTurnUndo } = await import("../src/server/turnUndo");
    const snapshot = {
      createdAt: 300,
      kind: "turn" as const,
      label: "Aria",
      round: 1,
      turnIndex: 0,
      pendingStart: {},
      tokens: [],
      characters: [],
      templates: [],
    };
    saveTurnUndo(campaignId, snapshot);
    clearTurnUndo(campaignId);
    expect(loadTurnUndo(campaignId)).toBeNull();

    saveTurnUndo(campaignId, snapshot);
    db.prepare("DELETE FROM campaigns WHERE id = ?").run(campaignId);
    expect(loadTurnUndo(campaignId)).toBeNull();
  });
});
