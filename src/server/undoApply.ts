import type { FastifyInstance } from "fastify";
import { DRAWING_LIMIT, normalizeSceneDrawings } from "../shared/drawings";
import { filterInitiativeForPlayers } from "../shared/initiative";
import { normalizeAoeTemplates } from "../shared/templates";
import type { CharacterDraft, CharacterSummary } from "../shared/types";
import { getUser } from "./access";
import { broadcastCampaignSummary } from "./campaignEvents";
import {
  db,
  transaction,
  type CampaignRow,
  type CharacterRow,
  type SceneRow,
  type TokenRow,
} from "./db";
import { syncCharacterDraft } from "./routes/characters";
import { serializeInitiative, serializeToken, touchCampaign } from "./serialize";
import { sceneVisible, tokenEventsFor } from "./tokenEvents";
import { clearTurnUndo } from "./turnUndo";
import { now, parseJson } from "./util";
import type { UndoSnapshot } from "./undo";

export type UndoResult = { ok: true; label: string } | { ok: false; error: string };

function sceneRow(sceneId: string, campaignId: string): SceneRow | null {
  return (
    (db
      .prepare("SELECT * FROM scenes WHERE id = ? AND campaign_id = ?")
      .get(sceneId, campaignId) as SceneRow | undefined) ?? null
  );
}

function tokenRow(tokenId: string): TokenRow | null {
  return (
    (db.prepare("SELECT * FROM tokens WHERE id = ?").get(tokenId) as TokenRow | undefined) ?? null
  );
}

function emitToken(app: FastifyInstance, campaignId: string, row: TokenRow): void {
  const owner = row.owner_id ? getUser(row.owner_id) : null;
  tokenEventsFor(app, campaignId).updated(
    serializeToken(row, owner?.display_name ?? undefined),
    Boolean(row.hidden)
  );
}

function applySceneActivate(
  app: FastifyInstance,
  campaignId: string,
  snapshot: Extract<UndoSnapshot, { kind: "scene-activate" }>
): UndoResult {
  const state = db
    .prepare("SELECT active_scene_id FROM campaign_state WHERE campaign_id = ?")
    .get(campaignId) as { active_scene_id: string | null } | undefined;
  if (!state || state.active_scene_id !== snapshot.toSceneId) {
    return { ok: false, error: "The active scene has changed, so that switch cannot be undone." };
  }
  const from = sceneRow(snapshot.fromSceneId, campaignId);
  if (!from || from.visible === 0) {
    return { ok: false, error: "The previous scene is no longer available." };
  }
  db.prepare(
    "UPDATE campaign_state SET active_scene_id = ?, updated_at = ? WHERE campaign_id = ?"
  ).run(snapshot.fromSceneId, now(), campaignId);
  app.broadcastCampaign(campaignId, "scene:activated", { sceneId: snapshot.fromSceneId }, "all");
  touchCampaign(campaignId);
  return { ok: true, label: snapshot.label };
}

function applyTokenMove(
  app: FastifyInstance,
  campaignId: string,
  snapshot: Extract<UndoSnapshot, { kind: "token-move" }>
): UndoResult {
  if (!sceneRow(snapshot.sceneId, campaignId)) {
    return { ok: false, error: "That scene no longer exists." };
  }
  const current = snapshot.after.map((entry) => tokenRow(entry.id));
  if (
    current.some(
      (row, index) =>
        !row ||
        row.x !== snapshot.after[index].x ||
        row.y !== snapshot.after[index].y ||
        row.mounted_on_id !== snapshot.after[index].mountedOnId
    )
  ) {
    return { ok: false, error: "A token has moved since then, so that move cannot be undone." };
  }
  const ts = now();
  for (const entry of snapshot.before) {
    db.prepare(
      "UPDATE tokens SET x = ?, y = ?, mounted_on_id = ?, updated_at = ? WHERE id = ?"
    ).run(entry.x, entry.y, entry.mountedOnId, ts, entry.id);
  }
  for (const entry of snapshot.before) {
    const row = tokenRow(entry.id);
    if (row) emitToken(app, campaignId, row);
  }
  touchCampaign(campaignId);
  return { ok: true, label: snapshot.label };
}

function applyTokenDelete(
  app: FastifyInstance,
  campaignId: string,
  snapshot: Extract<UndoSnapshot, { kind: "token-delete" }>
): UndoResult {
  for (const token of snapshot.tokens) {
    if (!sceneRow(token.scene_id, campaignId)) {
      return { ok: false, error: "That scene no longer exists." };
    }
    if (tokenRow(token.id)) {
      return { ok: false, error: "A deleted token already exists again." };
    }
  }
  const state = db
    .prepare("SELECT initiative, turn_index, round FROM campaign_state WHERE campaign_id = ?")
    .get(campaignId) as { initiative: string; turn_index: number; round: number } | undefined;
  if (
    snapshot.initiative &&
    (!state ||
      state.initiative !== snapshot.initiative.after ||
      state.turn_index !== snapshot.initiative.afterTurnIndex)
  ) {
    return {
      ok: false,
      error: "Combat changed after that delete, so it cannot be undone safely.",
    };
  }
  try {
    transaction(() => {
      for (const token of snapshot.tokens) {
        const columns = Object.keys(token);
        const row = token as unknown as Record<string, string | number | null>;
        const values = columns.map((column) => row[column]);
        db.prepare(
          `INSERT INTO tokens (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
        ).run(...values);
      }
      for (const rider of snapshot.riders) {
        if (!tokenRow(rider.id)) continue;
        db.prepare("UPDATE tokens SET mounted_on_id = ?, updated_at = ? WHERE id = ?").run(
          rider.mountedOnId,
          now(),
          rider.id
        );
      }
    });
  } catch {
    return {
      ok: false,
      error: "Those tokens cannot be restored because a scene or owner was removed.",
    };
  }
  for (const token of snapshot.tokens) {
    const restored = tokenRow(token.id);
    if (!restored) continue;
    const owner = restored.owner_id ? getUser(restored.owner_id) : null;
    tokenEventsFor(app, campaignId).created(
      serializeToken(restored, owner?.display_name ?? undefined)
    );
  }
  for (const rider of snapshot.riders) {
    const riderRow = tokenRow(rider.id);
    if (riderRow) emitToken(app, campaignId, riderRow);
  }
  if (snapshot.initiative && state) {
    db.prepare(
      "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
    ).run(snapshot.initiative.before, snapshot.initiative.beforeTurnIndex, now(), campaignId);
    const entries = serializeInitiative(JSON.parse(snapshot.initiative.before));
    const hiddenTokenIds = new Set(
      (
        db
          .prepare(
            `SELECT t.id FROM tokens t JOIN scenes s ON s.id = t.scene_id
             WHERE s.campaign_id = ? AND (t.hidden = 1 OR s.visible = 0)`
          )
          .all(campaignId) as { id: string }[]
      ).map((entry) => entry.id)
    );
    const hiddenSceneIds = new Set(
      (
        db
          .prepare("SELECT id FROM scenes WHERE campaign_id = ? AND visible = 0")
          .all(campaignId) as {
          id: string;
        }[]
      ).map((entry) => entry.id)
    );
    const playerOrder = filterInitiativeForPlayers(
      entries,
      hiddenTokenIds,
      snapshot.initiative.beforeTurnIndex,
      hiddenSceneIds
    );
    app.broadcastCampaign(
      campaignId,
      "initiative:updated",
      {
        entries: playerOrder.entries,
        round: state.round,
        turnIndex: playerOrder.turnIndex,
        canUndoTurn: false,
        undoTurnLabel: null,
        undoTurnKind: null,
      },
      "players"
    );
    app.broadcastCampaign(
      campaignId,
      "initiative:updated",
      {
        entries,
        round: state.round,
        turnIndex: snapshot.initiative.beforeTurnIndex,
        canUndoTurn: false,
        undoTurnLabel: null,
        undoTurnKind: null,
      },
      "gm"
    );
    clearTurnUndo(campaignId);
  }
  touchCampaign(campaignId);
  return { ok: true, label: snapshot.label };
}

function applyDrawings(
  app: FastifyInstance,
  campaignId: string,
  snapshot: Extract<UndoSnapshot, { kind: "drawings" }>
): UndoResult {
  const scene = sceneRow(snapshot.sceneId, campaignId);
  if (!scene) return { ok: false, error: "That scene no longer exists." };
  const current = normalizeSceneDrawings(parseJson(scene.drawings, []), scene.width, scene.height);
  const known = new Set(current.map((drawing) => drawing.id));
  const restored = [...current, ...snapshot.drawings.filter((drawing) => !known.has(drawing.id))];
  if (restored.length > DRAWING_LIMIT) {
    return { ok: false, error: "The drawing layer is full; clear some drawings first." };
  }
  db.prepare("UPDATE scenes SET drawings = ?, updated_at = ? WHERE id = ?").run(
    JSON.stringify(restored),
    now(),
    snapshot.sceneId
  );
  if (scene.visible !== 0) {
    app.broadcastCampaign(
      campaignId,
      "scene:drawings",
      { sceneId: snapshot.sceneId, drawings: restored },
      "players"
    );
  }
  app.broadcastCampaign(
    campaignId,
    "scene:drawings",
    { sceneId: snapshot.sceneId, drawings: restored },
    "gm"
  );
  touchCampaign(campaignId);
  return { ok: true, label: snapshot.label };
}

function applyTemplates(
  app: FastifyInstance,
  campaignId: string,
  snapshot: Extract<UndoSnapshot, { kind: "templates" }>
): UndoResult {
  const scene = sceneRow(snapshot.sceneId, campaignId);
  if (!scene) return { ok: false, error: "That scene no longer exists." };
  const current = normalizeAoeTemplates(parseJson(scene.templates, []));
  const known = new Set(current.map((template) => template.id));
  const restored = [
    ...current,
    ...snapshot.templates.filter((template) => !known.has(template.id)),
  ].slice(-20);
  db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
    JSON.stringify(restored),
    now(),
    snapshot.sceneId
  );
  if (sceneVisible(snapshot.sceneId)) {
    app.broadcastCampaign(
      campaignId,
      "scene:templates",
      { sceneId: snapshot.sceneId, templates: restored.filter((entry) => !entry.hidden) },
      "players"
    );
  }
  app.broadcastCampaign(
    campaignId,
    "scene:templates",
    { sceneId: snapshot.sceneId, templates: restored },
    "gm"
  );
  clearTurnUndo(campaignId);
  touchCampaign(campaignId);
  return { ok: true, label: snapshot.label };
}

function applyCharacters(
  app: FastifyInstance,
  campaignId: string,
  snapshot: Extract<UndoSnapshot, { kind: "characters" }>
): UndoResult {
  const ids = snapshot.rows.map((row) => row.id);
  const placeholders = ids.map(() => "?").join(", ");
  const current = db
    .prepare(`SELECT * FROM characters WHERE id IN (${placeholders})`)
    .all(...ids) as CharacterRow[];
  if (current.length !== snapshot.rows.length) {
    return { ok: false, error: "A character was removed, so that action cannot be undone." };
  }
  const currentById = new Map(current.map((row) => [row.id, row]));
  for (const row of snapshot.rows) {
    if (currentById.get(row.id)?.revision !== row.afterRevision) {
      return {
        ok: false,
        error: "A character changed after that action, so it cannot be undone safely.",
      };
    }
  }
  const ts = now();
  db.exec("BEGIN");
  try {
    for (const row of snapshot.rows) {
      db.prepare(
        "UPDATE characters SET data = ?, summary = ?, updated_at = ?, revision = revision + 1 WHERE id = ?"
      ).run(row.data, row.summary, ts, row.id);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  for (const row of snapshot.rows) {
    const updated = currentById.get(row.id);
    if (!updated) continue;
    let draft: CharacterDraft;
    let summary: CharacterSummary | null = null;
    try {
      draft = JSON.parse(row.data) as CharacterDraft;
      summary = row.summary ? (JSON.parse(row.summary) as CharacterSummary) : null;
    } catch {
      continue;
    }
    if (!summary) continue;
    try {
      syncCharacterDraft(app, updated, draft, summary);
    } catch {
      // The database restore already succeeded; a broadcast failure must not
      // turn the undo into a partial failure.
    }
  }
  const campaign = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaignId) as
    CampaignRow | undefined;
  if (campaign) broadcastCampaignSummary(app, campaign);
  clearTurnUndo(campaignId);
  touchCampaign(campaignId);
  return { ok: true, label: snapshot.label };
}

export function applyUndo(
  app: FastifyInstance,
  campaignId: string,
  snapshot: UndoSnapshot
): UndoResult {
  switch (snapshot.kind) {
    case "scene-activate":
      return applySceneActivate(app, campaignId, snapshot);
    case "token-move":
      return applyTokenMove(app, campaignId, snapshot);
    case "token-delete":
      return applyTokenDelete(app, campaignId, snapshot);
    case "drawings":
      return applyDrawings(app, campaignId, snapshot);
    case "templates":
      return applyTemplates(app, campaignId, snapshot);
    case "characters":
      return applyCharacters(app, campaignId, snapshot);
    default:
      return { ok: false, error: "That action cannot be undone." };
  }
}
