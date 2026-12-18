import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import type { Server } from "socket.io";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyCharacterDraft } from "../src/shared/rules";

/**
 * Character saves must not interrupt play when a campaign ruleset or source
 * pack excludes an option on the sheet. The route keeps the save, records the
 * conflict in the summary, and tells the GM privately instead of rejecting it.
 */
describe("character saves with out-of-scope campaign options", () => {
  let app: FastifyInstance;
  let db: typeof import("../src/server/db").db;
  let gmToken: string;
  let playerToken: string;
  let campaignId: string;
  let tempDir: string;

  const heroId = "character_rules_hero";
  const cleanId = "character_rules_clean";
  const strixAncestryId = "anc:GXcC6oVa5quzgNHD";
  const humanAncestryId = "anc:IiG7DgeLWYrSNXuX";

  type MessageRow = {
    user_id: string | null;
    author_name: string;
    type: string;
    visibility: string;
    content: string;
  };

  const readCharacterRow = (characterId: string) =>
    db.prepare("SELECT data, summary, revision FROM characters WHERE id = ?").get(characterId) as {
      data: string;
      summary: string | null;
      revision: number;
    };

  const readMessages = () =>
    db
      .prepare("SELECT * FROM messages WHERE campaign_id = ? ORDER BY created_at ASC, rowid ASC")
      .all(campaignId) as MessageRow[];

  const saveCharacter = (characterId: string, token: string, payload: Record<string, unknown>) =>
    app.inject({
      method: "PUT",
      url: `/api/characters/${characterId}`,
      headers: { cookie: `runehall_session=${token}` },
      payload,
    });

  const insertCharacter = (id: string, name: string) => {
    const timestamp = Date.now();
    const draft = emptyCharacterDraft(name);
    db.prepare(
      `INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(id, "user_player", campaignId, name, JSON.stringify(draft), timestamp, timestamp);
  };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-save-rules-"));
    process.env.DATABASE_PATH = path.join(tempDir, "save-rules.db");
    process.env.DATA_DIR = tempDir;

    const [
      { default: Fastify },
      { db: database },
      { attachUser, createSession },
      { registerCharacterRoutes },
    ] = await Promise.all([
      import("fastify"),
      import("../src/server/db"),
      import("../src/server/auth"),
      import("../src/server/routes/characters"),
    ]);
    db = database;

    const timestamp = Date.now();
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("user_gm", "gm", "Game Master", "unused", timestamp);
    db.prepare(
      "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run("user_player", "player", "Player", "unused", timestamp);
    campaignId = "campaign_rules_save";
    db.prepare(
      `INSERT INTO campaigns (id, name, description, gm_id, invite_code, created_at, updated_at, ruleset)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(campaignId, "Rules Save Test", "", "user_gm", "RULES1", timestamp, timestamp, "core");
    db.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)"
    ).run(campaignId, "user_gm", "gm", timestamp);
    db.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)"
    ).run(campaignId, "user_player", "player", timestamp);

    insertCharacter(heroId, "Aria");
    insertCharacter(cleanId, "Borin");

    gmToken = createSession("user_gm");
    playerToken = createSession("user_player");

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

  it("keeps player status and sheet saves, counts the conflict, and sends one GM notice", async () => {
    const initial = readCharacterRow(heroId);
    const outOfScopeDraft = {
      ...JSON.parse(initial.data),
      ancestryId: strixAncestryId,
    };

    const savedByGm = await saveCharacter(heroId, gmToken, {
      expectedRevision: initial.revision,
      data: outOfScopeDraft,
    });
    expect(savedByGm.statusCode).toBe(200);
    const gmCharacter = (
      savedByGm.json() as {
        character: {
          data: { ancestryId: string; play: Record<string, unknown> };
          summary: { validationErrors?: number };
          revision: number;
        };
      }
    ).character;
    expect(gmCharacter.data.ancestryId).toBe(strixAncestryId);
    expect(gmCharacter.summary.validationErrors).toBeGreaterThan(0);
    expect(readMessages()).toHaveLength(0);

    const savedByPlayer = await saveCharacter(heroId, playerToken, {
      expectedRevision: gmCharacter.revision,
      data: {
        ...gmCharacter.data,
        ancestryId: strixAncestryId,
        play: {
          ...gmCharacter.data.play,
          hp: 7,
          conditions: [{ name: "Prone", value: null, duration: null }],
        },
      },
    });
    expect(savedByPlayer.statusCode).toBe(200);
    const playerCharacter = (
      savedByPlayer.json() as {
        character: {
          data: {
            ancestryId: string;
            play: { hp: number; conditions: { name: string }[] };
          };
          summary: { validationErrors?: number };
          revision: number;
        };
      }
    ).character;
    expect(playerCharacter.data.ancestryId).toBe(strixAncestryId);
    expect(playerCharacter.data.play.hp).toBe(7);
    expect(playerCharacter.data.play.conditions[0]?.name).toBe("Prone");
    expect(playerCharacter.summary.validationErrors).toBeGreaterThan(0);

    const notices = readMessages();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      user_id: null,
      author_name: "Rules",
      type: "system",
      visibility: "gm",
      content:
        "Aria has options outside Core Remastered: Ancestry: Strix (Pathfinder Lost Omens Cheliax, Infernal Inheritance). The save was allowed so play could continue; review the character when convenient.",
    });

    const repeatedSave = await saveCharacter(heroId, playerToken, {
      expectedRevision: playerCharacter.revision,
      data: {
        ...playerCharacter.data,
        play: {
          ...playerCharacter.data.play,
          hp: 6,
        },
      },
    });
    expect(repeatedSave.statusCode).toBe(200);
    expect(readMessages()).toHaveLength(1);

    const savedAgainByGm = await saveCharacter(heroId, gmToken, {
      expectedRevision: (repeatedSave.json() as { character: { revision: number } }).character
        .revision,
      data: {
        ...playerCharacter.data,
        play: {
          ...playerCharacter.data.play,
          hp: 5,
        },
      },
    });
    expect(savedAgainByGm.statusCode).toBe(200);
    expect(readMessages()).toHaveLength(1);
  });

  it("does not send a GM notice when a player's character fits the campaign", async () => {
    const beforeNotices = readMessages().length;
    const initial = readCharacterRow(cleanId);
    const saved = await saveCharacter(cleanId, playerToken, {
      expectedRevision: initial.revision,
      data: {
        ...JSON.parse(initial.data),
        ancestryId: humanAncestryId,
        play: {
          ...JSON.parse(initial.data).play,
          hp: 8,
        },
      },
    });
    expect(saved.statusCode).toBe(200);
    const character = (
      saved.json() as { character: { data: { ancestryId: string; play: { hp: number } } } }
    ).character;
    expect(character.data.ancestryId).toBe(humanAncestryId);
    expect(character.data.play.hp).toBe(8);
    expect(readMessages()).toHaveLength(beforeNotices);
  });
});
