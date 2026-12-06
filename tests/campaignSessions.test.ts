import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import type { Server } from "socket.io";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyCharacterDraft } from "../src/shared/rules";

describe("campaign session log", () => {
  let app: FastifyInstance;
  let db: typeof import("../src/server/db").db;
  let gmCookie: string;
  let playerCookie: string;
  let outsiderCookie: string;
  let campaignId: string;
  let tempDir: string;
  const heroIds = ["session_hero_one", "session_hero_two"];

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "runehall-sessions-"));
    process.env.DATABASE_PATH = path.join(tempDir, "sessions.db");
    process.env.DATA_DIR = tempDir;

    const [
      { default: Fastify },
      { db: database },
      { attachUser, createSession },
      { registerCampaignRoutes },
    ] = await Promise.all([
      import("fastify"),
      import("../src/server/db"),
      import("../src/server/auth"),
      import("../src/server/routes/campaigns"),
    ]);
    db = database;

    const timestamp = Date.now();
    const insertUser = (id: string, username: string) =>
      db
        .prepare(
          "INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
        )
        .run(id, username, username, "unused", timestamp);
    insertUser("user_gm", "gm");
    insertUser("user_player", "player");
    insertUser("user_outsider", "outsider");

    campaignId = "campaign_sessions";
    db.prepare(
      `INSERT INTO campaigns (id, name, description, gm_id, invite_code, ruleset, created_at, updated_at, last_played_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      campaignId,
      "Session Test",
      "",
      "user_gm",
      "SESS1",
      "core",
      timestamp,
      timestamp,
      timestamp
    );
    const insertMember = (userId: string, role: "gm" | "player") =>
      db
        .prepare(
          "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at, color) VALUES (?, ?, ?, ?, ?)"
        )
        .run(campaignId, userId, role, timestamp, "#8b6cf6");
    insertMember("user_gm", "gm");
    insertMember("user_player", "player");

    for (const [index, id] of heroIds.entries()) {
      const draft = emptyCharacterDraft(`Hero ${index + 1}`);
      draft.play.heroPoints = 0;
      db.prepare(
        `INSERT INTO characters (id, user_id, campaign_id, name, data, summary, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
      ).run(id, "user_player", campaignId, draft.name, JSON.stringify(draft), timestamp, timestamp);
    }

    gmCookie = `runehall_session=${createSession("user_gm")}`;
    playerCookie = `runehall_session=${createSession("user_player")}`;
    outsiderCookie = `runehall_session=${createSession("user_outsider")}`;

    app = Fastify();
    app.decorateRequest("user", null);
    app.decorate("io", null as unknown as Server);
    app.decorate("broadcastCampaign", () => undefined);
    app.addHook("preHandler", async (request) => {
      attachUser(request);
    });
    await registerCampaignRoutes(app);
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.DATABASE_PATH;
    delete process.env.DATA_DIR;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // The SQLite handle can keep the temp file open on Windows.
    }
  });

  const post = (url: string, cookie: string, payload: Record<string, unknown> = {}) =>
    app.inject({
      method: "POST",
      url,
      headers: { cookie },
      payload,
    });

  it("lets only the GM start a session and restores one Hero Point", async () => {
    const denied = await post(`/api/campaigns/${campaignId}/sessions/start`, playerCookie);
    expect(denied.statusCode).toBe(403);

    const started = await post(`/api/campaigns/${campaignId}/sessions/start`, gmCookie);
    expect(started.statusCode).toBe(201);
    const body = started.json() as {
      session: { number: number; status: string; startedBy: string };
      sessions: unknown[];
    };
    expect(body.session).toMatchObject({ number: 1, status: "active", startedBy: "user_gm" });
    expect(body.sessions).toHaveLength(1);

    for (const id of heroIds) {
      const row = db.prepare("SELECT data FROM characters WHERE id = ?").get(id) as {
        data: string;
      };
      expect((JSON.parse(row.data) as { play: { heroPoints: number } }).play.heroPoints).toBe(1);
    }
  });

  it("refuses a second active session", async () => {
    const duplicate = await post(`/api/campaigns/${campaignId}/sessions/start`, gmCookie);
    expect(duplicate.statusCode).toBe(409);
  });

  it("ends the active session with a recap and numbers the next one", async () => {
    const ended = await post(`/api/campaigns/${campaignId}/sessions/end`, gmCookie, {
      title: "The Drowned Abbey",
      summary: "The party found the crown and lost the ferryman.",
    });
    expect(ended.statusCode).toBe(200);
    const endedBody = ended.json() as {
      session: { status: string; title: string; summary: string; endedAt: number };
    };
    expect(endedBody.session).toMatchObject({
      status: "ended",
      title: "The Drowned Abbey",
      summary: "The party found the crown and lost the ferryman.",
    });
    expect(endedBody.session.endedAt).toBeGreaterThan(0);

    const started = await post(`/api/campaigns/${campaignId}/sessions/start`, gmCookie);
    expect(started.statusCode).toBe(201);
    expect((started.json() as { session: { number: number } }).session.number).toBe(2);
  });

  it("allows the GM to edit a session recap", async () => {
    const list = await app.inject({
      method: "GET",
      url: `/api/campaigns/${campaignId}/sessions`,
      headers: { cookie: gmCookie },
    });
    expect(list.statusCode).toBe(200);
    const sessions = (list.json() as { sessions: { id: string; status: string }[] }).sessions;
    const ended = sessions.find((session) => session.status === "ended");
    expect(ended).toBeDefined();

    const patched = await app.inject({
      method: "PATCH",
      url: `/api/campaigns/${campaignId}/sessions/${ended!.id}`,
      headers: { cookie: gmCookie },
      payload: { summary: "Revised recap." },
    });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as { session: { summary: string } }).session.summary).toBe(
      "Revised recap."
    );
  });

  it("rejects non-members from reading the session log", async () => {
    const denied = await app.inject({
      method: "GET",
      url: `/api/campaigns/${campaignId}/sessions`,
      headers: { cookie: outsiderCookie },
    });
    expect(denied.statusCode).toBe(403);
  });
});
