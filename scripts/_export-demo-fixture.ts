/**
 * One-off generator for the Sprint 5 demo campaign fixture.
 *
 * Copies the local scratch demo database (data/demo/runehall.db, gitignored)
 * to a throwaway file, serializes its Gloomwater scene, pregens, and tokens
 * into the campaign-import format, and writes src/server/demoCampaign.json.
 * Nothing here touches a live DB.
 *
 * Run with: npx tsx scripts/_export-demo-fixture.ts
 */
import fs from "node:fs";
import path from "node:path";
import { DEMO_HEROES, DEMO_MONSTERS } from "../src/shared/demoArt";

const root = process.cwd();
const source = path.join(root, "data", "demo", "runehall.db");
const copy = path.join(root, "data", "demo", ".fixture-source.db");
fs.copyFileSync(source, copy);
process.env.DATABASE_PATH = copy;

const { db } = await import("../src/server/db");
const { serializeArchivedToken, serializeCharacter, serializeScene } =
  await import("../src/server/serialize");

type Row = Record<string, unknown>;

const campaign = db
  .prepare("SELECT * FROM campaigns WHERE name = ?")
  .get("The Sunken Vault") as Row;
if (!campaign) throw new Error("The demo campaign was not found in data/demo/runehall.db.");

const sceneRow = db
  .prepare("SELECT * FROM scenes WHERE campaign_id = ? AND image_url IS NOT NULL LIMIT 1")
  .get(campaign.id) as Row | undefined;
if (!sceneRow) throw new Error("The demo map scene was not found.");

const gmId = campaign.gm_id as string;
const scene = serializeScene(sceneRow as never);
const demoScene = {
  ...scene,
  name: "Gloomwater Cavern — The Sunken Vault",
  fogEnabled: false,
  revealed: [],
  sortOrder: 0,
};

const characters = (
  db
    .prepare("SELECT * FROM characters WHERE campaign_id = ? ORDER BY name ASC")
    .all(campaign.id) as Row[]
).map((row) => {
  const character = serializeCharacter(row as never);
  const portraitUrl =
    DEMO_HEROES.find((hero) => hero.name === character.name)?.portraitUrl ??
    character.data.portraitUrl;
  // The importer maps the exporting GM's id to the account that creates the
  // demo, so every pregen belongs to that account until players are invited.
  return {
    ...character,
    userId: gmId,
    data: { ...character.data, portraitUrl },
    summary: { ...character.summary, portraitUrl },
  };
});

const tokens = (
  db
    .prepare("SELECT * FROM tokens WHERE scene_id = ? ORDER BY sort_order ASC")
    .all(sceneRow.id) as Row[]
).map((row, index) => {
  const token = serializeArchivedToken(row as never);
  return {
    ...token,
    imageUrl:
      DEMO_MONSTERS.find((monster) => monster.id === token.monsterId)?.portraitUrl ??
      token.imageUrl,
    ownerId: token.characterId ? gmId : null,
    hpCurrent: token.hpMax,
    sortOrder: index,
    encounterId: null,
  };
});

const now = Date.now();
const fixture = {
  format: "runehall-campaign",
  version: 1,
  exportedAt: new Date(now).toISOString(),
  campaign: {
    name: "The Sunken Vault (demo)",
    description:
      "A level-4 demo table: four pregenerated heroes, the drowned Gloomwater Cavern, and a ready-to-run cavern troll encounter. Invite friends or explore it solo. The data is synthetic.",
    ruleset: "expanded",
    xpMode: "milestone",
    freeArchetype: false,
    automaticBonusProgression: false,
    playerItemGrant: false,
    mapLayersEnabled: true,
  },
  members: [
    {
      id: gmId,
      username: "demo_gm",
      displayName: "Game Master",
      role: "gm",
    },
  ],
  characters,
  scenes: [demoScene],
  tokens,
  messages: [
    {
      id: "msg_demo_welcome",
      sceneId: demoScene.id,
      userId: gmId,
      authorName: "Game Master",
      type: "chat",
      content:
        "Welcome to The Sunken Vault. This demo campaign is yours to poke at: open the party, inspect a pregen, or launch the Cavern Ambush encounter from the encounter builder.",
      visibility: "all",
      createdAt: now,
    },
    {
      id: "msg_demo_hint",
      sceneId: demoScene.id,
      userId: gmId,
      authorName: "Game Master",
      type: "chat",
      content:
        "The four pregens and the troll are already placed on the map. Open the Journal for a short handout, or invite a friend with the Invite button.",
      visibility: "all",
      createdAt: now + 1,
    },
  ],
  journal: [
    {
      id: "journal_demo_handout",
      title: "Handout — The Sunken Vault",
      content:
        "<p>The drowned vault beneath Gloomwater was sealed for a century. Its outer chamber is cold, wet, and lit by faint blue crystals. A cavern troll has made a lair of the inner vault, and its bat swarm nests above the waterline.</p><p>The party is level 4. The troll is a serious threat; the bats harass anyone who stays at range. This handout is visible to players.</p>",
      visible: true,
      kind: "handout",
      questStatus: "none",
      createdBy: gmId,
      createdAt: now,
      updatedAt: now,
    },
  ],
  encounters: [
    {
      id: "enc_demo_cavern_ambush",
      name: "Cavern Ambush",
      description:
        "A cavern troll and two giant bats defend the drowned vault. Use the placed tokens to run it immediately, or add the combatants from the encounter builder.",
      sceneId: demoScene.id,
      sortOrder: 0,
      combatants: [
        {
          monsterId: "mon:yHduMu4VBVUHnssz",
          name: "Cavern Troll",
          level: 6,
          count: 1,
          hp: 135,
          ac: 22,
          perception: 14,
          notes: "Regeneration 20 (deactivated by acid or sonic).",
          wave: 1,
          sortOrder: 0,
        },
        {
          monsterId: "mon:xnpuGO8jEMba9wy5",
          name: "Giant Bat",
          level: 2,
          count: 2,
          hp: 30,
          ac: 18,
          perception: 11,
          notes: "Echolocation; the swarm harasses ranged characters.",
          wave: 1,
          sortOrder: 1,
        },
      ],
    },
  ],
  state: {
    activeSceneId: demoScene.id,
    initiative: [],
    round: 1,
    turnIndex: 0,
  },
  note: "Generated from data/demo/runehall.db for the built-in demo campaign. Synthetic data only.",
};

const output = path.join(root, "src", "server", "demoCampaign.json");
fs.writeFileSync(output, `${JSON.stringify(fixture, null, 2)}\n`);
console.log(`Wrote ${output} (${(fs.statSync(output).size / 1024).toFixed(1)} KB)`);
console.log(
  `Campaign: ${fixture.campaign.name}; ${characters.length} characters; ${tokens.length} tokens; ${fixture.encounters.length} encounter.`
);

for (const suffix of ["", "-wal", "-shm"]) {
  try {
    fs.unlinkSync(`${copy}${suffix}`);
  } catch {
    // The temp copy is best-effort cleanup; SQLite may hold it open.
  }
}
