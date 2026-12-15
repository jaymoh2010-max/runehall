import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { uploadReferencedInUserCampaigns, canUseUploadReference } from "../src/server/uploadAccess";

function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE campaigns (id TEXT PRIMARY KEY, gm_id TEXT NOT NULL);
    CREATE TABLE campaign_members (campaign_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE characters (
      id TEXT PRIMARY KEY,
      campaign_id TEXT,
      user_id TEXT,
      data TEXT NOT NULL,
      summary TEXT
    );
    CREATE TABLE scenes (id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL);
    CREATE TABLE tokens (id TEXT PRIMARY KEY, scene_id TEXT NOT NULL, image_url TEXT);
    CREATE TABLE uploaded_assets (
      filename TEXT PRIMARY KEY,
      campaign_id TEXT,
      uploaded_by TEXT
    );
    CREATE TABLE campaign_join_requests (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      character_id TEXT,
      status TEXT NOT NULL
    );
  `);
  return db;
}

describe("uploaded portrait access", () => {
  it("allows a character portrait from another campaign when the viewer is a member", () => {
    const db = database();
    db.prepare("INSERT INTO campaigns (id, gm_id) VALUES (?, ?)").run("campaign", "gm");
    db.prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)").run(
      "campaign",
      "player"
    );
    db.prepare("INSERT INTO characters (id, campaign_id, data, summary) VALUES (?, ?, ?, ?)").run(
      "character",
      "campaign",
      JSON.stringify({ portraitUrl: "/uploads/portrait.png" }),
      JSON.stringify({ portraitUrl: "/uploads/portrait.png" })
    );

    expect(uploadReferencedInUserCampaigns(db, "player", "portrait.png")).toBe(true);
    expect(uploadReferencedInUserCampaigns(db, "stranger", "portrait.png")).toBe(false);
    expect(uploadReferencedInUserCampaigns(db, "player", "other.png")).toBe(false);
    db.close();
  });

  it("allows token art referenced by a scene in the viewer's campaign", () => {
    const db = database();
    db.prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)").run(
      "campaign",
      "player"
    );
    db.prepare("INSERT INTO scenes (id, campaign_id) VALUES (?, ?)").run("scene", "campaign");
    db.prepare("INSERT INTO tokens (id, scene_id, image_url) VALUES (?, ?, ?)").run(
      "token",
      "scene",
      "/uploads/token.png"
    );

    expect(uploadReferencedInUserCampaigns(db, "player", "token.png")).toBe(true);
    expect(uploadReferencedInUserCampaigns(db, "stranger", "token.png")).toBe(false);
    db.close();
  });

  it("allows a GM to view a pending join request portrait", () => {
    const db = database();
    db.prepare("INSERT INTO campaigns (id, gm_id) VALUES (?, ?)").run("campaign", "gm");
    db.prepare("INSERT INTO characters (id, campaign_id, data) VALUES (?, ?, ?)").run(
      "pending",
      null,
      JSON.stringify({ portraitUrl: "/uploads/pending.png" })
    );
    db.prepare(
      "INSERT INTO campaign_join_requests (id, campaign_id, character_id, status) VALUES (?, ?, ?, ?)"
    ).run("request", "campaign", "pending", "pending");

    expect(uploadReferencedInUserCampaigns(db, "gm", "pending.png")).toBe(true);
    expect(uploadReferencedInUserCampaigns(db, "player", "pending.png")).toBe(false);
    db.close();
  });

  it("rejects a new reference to another campaign's upload", () => {
    const db = database();
    db.prepare(
      "INSERT INTO uploaded_assets (filename, campaign_id, uploaded_by) VALUES (?, ?, ?)"
    ).run("foreign.png", "campaign-a", "gm-a");
    expect(canUseUploadReference(db, "player-b", "campaign-a", "/uploads/foreign.png")).toBe(true);
    expect(canUseUploadReference(db, "player-b", "campaign-b", "/uploads/foreign.png")).toBe(false);
    expect(canUseUploadReference(db, "gm-a", "campaign-b", "/uploads/foreign.png")).toBe(true);
    expect(canUseUploadReference(db, "player-b", "campaign-b", "/maps/cavern-beach-cave.png")).toBe(
      true
    );
    db.close();
  });
});
