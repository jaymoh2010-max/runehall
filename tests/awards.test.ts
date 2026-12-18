import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import type { Server } from "socket.io";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyCharacterDraft } from "../src/shared/rules";
import { itemAllowedByContent } from "../src/shared/content";
import type { Equipment } from "../src/shared/types";

/**
 * Regression coverage for the GM award route. These tests build the real
 * character routes against a temporary SQLite database so a single-character
 * award is verified from the request through to the stored drafts.
 */
describe("campaign treasure award targets", () => {
  let app: FastifyInstance;
  let db: typeof import("../src/server/db").db;
  let equipment: Equipment[];
  let sessionToken: string;
  let playerSessionToken: string;
  let campaignId: string;
  let ariaId: string;
  let borinId: string;
  let tempDir: string;

  const readCurrency = (characterId: string) => {
    const row = db.prepare("SELECT data FROM characters WHERE id = ?").get(characterId) as {
      data: string;
    };
    return JSON.parse(row.data).currency as { gp: number; sp: number; cp: number };
  };

  const readItemQuantity = (characterId: string, itemId: string) => {
    const row = db.prepare("SELECT data FROM characters WHERE id = ?").get(characterId) as {
      data: string;
    };
    const draft = JSON.parse(row.data) as { equipment: { itemId: string; quantity: number }[] };
    return draft.equipment
      .filter((entry) => entry.itemId === itemId)
      .reduce((sum, entry) => sum + entry.quantity, 0);
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-awards-"));
    process.env.DATABASE_PATH = path.join(tempDir, "awards.db");
    process.env.DATA_DIR = tempDir;

    const [
      { default: Fastify },
      { db: database },
      { attachUser, createSession },
      { registerCharacterRoutes },
      { equipment: compendiumEquipment },
    ] = await Promise.all([
      import("fastify"),
      import("../src/server/db"),
      import("../src/server/auth"),
      import("../src/server/routes/characters"),
      import("../src/server/compendium"),
    ]);
    db = database;
    equipment = compendiumEquipment;

    const timestamp = Date.now();
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("user_gm", "gm", "Game Master", "unused", timestamp);
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("user_player", "player", "Player", "unused", timestamp);
    campaignId = "campaign_awards";
    db.prepare(
      `INSERT INTO campaigns (id, name, description, gm_id, invite_code, created_at, updated_at, ruleset)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(campaignId, "Award Test", "", "user_gm", "AWARD1", timestamp, timestamp, "core");
    db.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)"
    ).run(campaignId, "user_gm", "gm", timestamp);
    db.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)"
    ).run(campaignId, "user_player", "player", timestamp);

    const insertCharacter = (id: string, name: string) => {
      const draft = emptyCharacterDraft(name);
      db.prepare(
        `INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, "user_player", campaignId, name, JSON.stringify(draft), null, timestamp, timestamp);
    };
    ariaId = "character_aria";
    borinId = "character_borin";
    insertCharacter(ariaId, "Aria");
    insertCharacter(borinId, "Borin");

    sessionToken = createSession("user_gm");
    playerSessionToken = createSession("user_player");

    app = Fastify();
    app.decorateRequest("user", null);
    app.decorate("io", null as unknown as Server);
    app.decorate("broadcastCampaign", () => undefined);
    app.addHook("preHandler", async (request) => {
      attachUser(request);
    });
    await registerCharacterRoutes(app);
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.DATABASE_PATH;
    delete process.env.DATA_DIR;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // The SQLite handle can keep the temp file open on Windows; the OS will
      // clean the temporary directory up later.
    }
  });

  const award = (payload: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/awards`,
      headers: { cookie: `runehall_session=${sessionToken}` },
      payload,
    });

  it("awards gold to only the selected character", async () => {
    const beforeBorin = readCurrency(borinId);
    const response = await award({
      target: "character",
      characterId: ariaId,
      kind: "gold",
      currency: { gp: 10, sp: 0, cp: 0 },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json() as { characters: { id: string }[]; message: string };
    expect(body.characters.map((character) => character.id)).toEqual([ariaId]);
    expect(body.message).toContain("Aria");
    expect(readCurrency(ariaId)).toEqual({ gp: 10, sp: 0, cp: 0 });
    expect(readCurrency(borinId)).toEqual(beforeBorin);
  });

  it("rejects an unrecognized target instead of awarding the party", async () => {
    const beforeAria = readCurrency(ariaId);
    const beforeBorin = readCurrency(borinId);
    // Old clients sent the character id as `target`; that must not fall back
    // to a party award.
    const response = await award({
      target: ariaId,
      characterId: ariaId,
      kind: "gold",
      currency: { gp: 5, sp: 0, cp: 0 },
    });

    expect(response.statusCode).toBe(400);
    expect(readCurrency(ariaId)).toEqual(beforeAria);
    expect(readCurrency(borinId)).toEqual(beforeBorin);
  });

  it("rejects items outside the campaign ruleset", async () => {
    const illegal = equipment.find(
      (item) => item.price.cpTotal > 0 && !itemAllowedByContent(item, "core", false)
    );
    expect(illegal).toBeTruthy();
    if (!illegal) return;

    const beforeAria = readCurrency(ariaId);
    const response = await award({
      target: "character",
      characterId: ariaId,
      kind: "item",
      itemId: illegal.id,
      quantity: 1,
    });

    expect(response.statusCode).toBe(400);
    expect(readItemQuantity(ariaId, illegal.id)).toBe(0);
    expect(readCurrency(ariaId)).toEqual(beforeAria);
  });

  it("lets a player grant themselves gear and sends the GM a private notice", async () => {
    const item = equipment.find(
      (entry) => entry.price.cpTotal > 0 && itemAllowedByContent(entry, "core", false)
    );
    expect(item).toBeTruthy();
    if (!item) return;

    const beforeCurrency = readCurrency(ariaId);
    const beforeQuantity = readItemQuantity(ariaId, item.id);
    const beforeNotices = (
      db
        .prepare("SELECT COUNT(*) AS count FROM messages WHERE campaign_id = ?")
        .get(campaignId) as { count: number }
    ).count;
    const response = await app.inject({
      method: "POST",
      url: `/api/characters/${ariaId}/items`,
      headers: { cookie: `runehall_session=${playerSessionToken}` },
      payload: { itemId: item.id, quantity: 2, mode: "grant" },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json() as { mode: string; costCp: number };
    expect(body.mode).toBe("grant");
    expect(body.costCp).toBe(0);
    expect(readItemQuantity(ariaId, item.id)).toBe(beforeQuantity + 2);
    expect(readCurrency(ariaId)).toEqual(beforeCurrency);

    const notices = db
      .prepare("SELECT * FROM messages WHERE campaign_id = ? ORDER BY created_at ASC, rowid ASC")
      .all(campaignId) as {
      user_id: string | null;
      author_name: string;
      type: string;
      content: string;
      visibility: string;
    }[];
    expect(notices).toHaveLength(beforeNotices + 1);
    expect(notices.at(-1)).toMatchObject({
      user_id: null,
      author_name: "Gear",
      type: "system",
      visibility: "gm",
      content: `Aria granted themselves 2× ${item.name} without paying.`,
    });
  });

  it("does not send a gear notice when the GM grants an item", async () => {
    const item = equipment.find(
      (entry) => entry.price.cpTotal > 0 && itemAllowedByContent(entry, "core", false)
    );
    expect(item).toBeTruthy();
    if (!item) return;

    const countNotices = () =>
      (
        db
          .prepare("SELECT COUNT(*) AS count FROM messages WHERE campaign_id = ?")
          .get(campaignId) as { count: number }
      ).count;
    const beforeNotices = countNotices();
    const response = await app.inject({
      method: "POST",
      url: `/api/characters/${ariaId}/items`,
      headers: { cookie: `runehall_session=${sessionToken}` },
      payload: { itemId: item.id, quantity: 1, mode: "grant" },
    });

    expect(response.statusCode).toBe(201);
    expect(countNotices()).toBe(beforeNotices);
  });
});
