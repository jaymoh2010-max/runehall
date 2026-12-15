import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import demoCampaign from "../src/server/demoCampaign.json";
import { preflightCampaignImport } from "../src/server/campaignImportLimits";

describe("demo campaign fixture", () => {
  it("passes the campaign archive preflight", () => {
    expect(() => preflightCampaignImport(demoCampaign)).not.toThrow();
    expect(demoCampaign.format).toBe("runehall-campaign");
    expect(demoCampaign.campaign.name).toContain("Sunken Vault");
  });

  it("uses only bundled assets and resets the sample fight", () => {
    const urls = JSON.stringify(demoCampaign);
    expect(urls).not.toContain("/uploads/");
    expect(demoCampaign.scenes[0]?.imageUrl).toBe("/maps/cavern-beach-cave.png");
    expect(demoCampaign.state.initiative).toEqual([]);
    for (const token of demoCampaign.tokens) {
      expect(token.hpCurrent).toBe(token.hpMax);
    }
  });

  it("ships a four-hero party and a troll-and-bats encounter", () => {
    expect(demoCampaign.characters).toHaveLength(4);
    expect(demoCampaign.characters.every((character) => character.data.level === 4)).toBe(true);
    expect(demoCampaign.tokens).toHaveLength(7);
    expect(demoCampaign.encounters).toHaveLength(1);
    const combatants = demoCampaign.encounters[0]!.combatants;
    expect(combatants.map((combatant) => combatant.name)).toEqual(["Cavern Troll", "Giant Bat"]);
    expect(combatants[1]!.count).toBe(2);
  });
});

describe("demo campaign import", () => {
  let tempDir: string;
  let db: typeof import("../src/server/db").db;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-demo-campaign-"));
    process.env.DATABASE_PATH = path.join(tempDir, "demo.db");
    process.env.DATA_DIR = tempDir;
    const [{ db: database }] = await Promise.all([import("../src/server/db")]);
    db = database;
    // The route attaches a real user; the importer only needs the row to exist.
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("user_demo", "demo_owner", "Demo Owner", "unused", Date.now());
  });

  afterAll(() => {
    delete process.env.DATABASE_PATH;
    delete process.env.DATA_DIR;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // SQLite keeps a handle open for the lifetime of the worker.
    }
  });

  it("creates playable characters, scene, tokens, and encounter", async () => {
    const { importCampaign } = await import("../src/server/campaignImport");
    const result = importCampaign("user_demo", demoCampaign);
    expect(result.stats).toMatchObject({
      characters: 4,
      scenes: 1,
      tokens: 7,
      encounters: 1,
    });

    const campaign = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(result.campaignId) as
      { name: string; gm_id: string } | undefined;
    expect(campaign?.name).toBe("The Sunken Vault (demo)");
    expect(campaign?.gm_id).toBe("user_demo");

    const characters = db
      .prepare("SELECT * FROM characters WHERE campaign_id = ? ORDER BY name")
      .all(result.campaignId) as { data: string }[];
    expect(characters).toHaveLength(4);
    expect(characters.every((row) => JSON.parse(row.data).level === 4)).toBe(true);

    const scene = db
      .prepare("SELECT * FROM scenes WHERE campaign_id = ?")
      .get(result.campaignId) as { image_url: string; fog_enabled: number } | undefined;
    expect(scene?.image_url).toBe("/maps/cavern-beach-cave.png");
    expect(scene?.fog_enabled).toBe(0);

    const tokens = db
      .prepare(
        "SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id WHERE s.campaign_id = ?"
      )
      .all(result.campaignId) as { hp_current: number; hp_max: number }[];
    expect(tokens).toHaveLength(7);
    expect(tokens.every((token) => token.hp_current === token.hp_max)).toBe(true);

    const combatants = db
      .prepare(
        "SELECT c.* FROM encounter_combatants c JOIN encounters e ON e.id = c.encounter_id WHERE e.campaign_id = ? ORDER BY c.sort_order"
      )
      .all(result.campaignId) as { name: string; count: number; monster_id: string }[];
    expect(combatants.map((combatant) => combatant.name)).toEqual(["Cavern Troll", "Giant Bat"]);
    expect(combatants[1]?.count).toBe(2);
    expect(combatants[0]?.monster_id).toBe("mon:yHduMu4VBVUHnssz");
  });

  it("preserves layers when importing a pre-layer archive", async () => {
    const { importCampaign } = await import("../src/server/campaignImport");
    const result = importCampaign("user_demo", {
      format: "runehall-campaign",
      version: 1,
      campaign: { name: "Legacy archive" },
      scenes: [
        {
          id: "old-scene",
          name: "Old vault",
          width: 10_000,
          height: 5_000,
          gridSize: 20,
          revealed: Array.from(
            { length: 25_000 },
            (_, index) => `${index % 500},${Math.floor(index / 500)}`
          ),
          losEnabled: true,
          walls: [{ id: "wall1", x1: 10, y1: 10, x2: 100, y2: 10, type: "wall", hidden: false }],
          ambientLight: "dim",
          visionScope: "per-player",
          wallCollision: true,
          props: [
            {
              id: "prop1",
              name: "Crate",
              x: 300,
              y: 300,
              width: 70,
              height: 70,
              rotation: 0,
              visible: true,
              locked: false,
            },
          ],
        },
        { id: "light-scene", name: "Lantern room" },
      ],
      tokens: [
        {
          id: "old-token",
          sceneId: "light-scene",
          name: "Lantern",
          x: 10,
          y: 10,
          lightRadius: 20,
        },
      ],
    });

    const scenes = db
      .prepare(
        "SELECT name, map_layers, fog_revealed FROM scenes WHERE campaign_id = ? ORDER BY name"
      )
      .all(result.campaignId) as {
      name: string;
      map_layers: string | null;
      fog_revealed: string;
    }[];
    const oldVault = scenes.find((scene) => scene.name === "Old vault")!;
    const lanternRoom = scenes.find((scene) => scene.name === "Lantern room")!;
    expect(JSON.parse(oldVault.map_layers!)).toEqual({
      walls: true,
      props: true,
      lighting: true,
      collision: true,
    });
    expect(JSON.parse(oldVault.fog_revealed)).toHaveLength(25_000);
    expect(JSON.parse(lanternRoom.map_layers!)).toEqual({
      walls: false,
      props: false,
      lighting: true,
      collision: false,
    });
  });

  it("copies accessible portable uploads into the imported campaign", async () => {
    const { importCampaign } = await import("../src/server/campaignImport");
    const filename = "portable-asset.png";
    const uploads = path.join(tempDir, "uploads");
    fs.mkdirSync(uploads, { recursive: true });
    fs.writeFileSync(path.join(uploads, filename), Buffer.from("portable image"));
    db.prepare(
      `INSERT INTO uploaded_assets
       (id, filename, original_name, mime_type, size, campaign_id, uploaded_by, created_at)
       VALUES (?, ?, ?, 'image/png', ?, NULL, ?, ?)`
    ).run("asset_portable", filename, "Portable Map.png", 14, "user_demo", Date.now());

    const result = importCampaign("user_demo", {
      format: "runehall-campaign",
      version: 1,
      campaign: { name: "Portable assets" },
      scenes: [{ id: "portable-scene", name: "Portable", imageUrl: `/uploads/${filename}` }],
    });
    const scene = db
      .prepare("SELECT image_url FROM scenes WHERE campaign_id = ?")
      .get(result.campaignId) as { image_url: string };
    expect(scene.image_url).toMatch(/^\/uploads\/portable-asset-\d+\.png$/);
    const copied = db
      .prepare("SELECT campaign_id, original_name FROM uploaded_assets WHERE filename = ?")
      .get(path.basename(scene.image_url)) as { campaign_id: string; original_name: string };
    expect(copied.campaign_id).toBe(result.campaignId);
    expect(copied.original_name).toBe("Portable Map.png");
  });

  it("only links exported usernames when explicitly requested", async () => {
    const { importCampaign } = await import("../src/server/campaignImport");
    db.prepare(
      "INSERT OR IGNORE INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("user_linked", "linked_player", "Linked Player", "unused", Date.now());
    const archive = {
      format: "runehall-campaign",
      version: 1,
      campaign: { name: "Member mapping" },
      members: [{ id: "export_player", username: "linked_player", role: "player" }],
    };
    const unlinked = importCampaign("user_demo", archive);
    const unlinkedMember = db
      .prepare("SELECT 1 AS ok FROM campaign_members WHERE campaign_id = ? AND user_id = ?")
      .get(unlinked.campaignId, "user_linked");
    expect(unlinkedMember).toBeUndefined();

    const linked = importCampaign("user_demo", archive, { linkMembers: true });
    const linkedMember = db
      .prepare("SELECT 1 AS ok FROM campaign_members WHERE campaign_id = ? AND user_id = ?")
      .get(linked.campaignId, "user_linked");
    expect(linkedMember).toBeTruthy();
  });
});
