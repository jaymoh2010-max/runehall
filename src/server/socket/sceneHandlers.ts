import { getCampaignRole } from "../access";
import { db, type SceneRow } from "../db";
import { now, newId, safeInt, safeString, parseJson, clamp } from "../util";
import { sceneFogCells } from "../../shared/fog";
import {
  nextSustainedExpiry,
  normalizeAoeTemplate,
  normalizeAoeTemplates,
} from "../../shared/templates";
import { normalizeWalls } from "../../shared/walls";
import { normalizeSceneProps } from "../../shared/props";
import { normalizeMapLayers, SIMPLE_MAP_LAYERS } from "../../shared/mapLayers";
import {
  canEraseDrawing,
  DRAWING_LIMIT,
  normalizeSceneDrawing,
  normalizeSceneDrawings,
} from "../../shared/drawings";
import {
  serializeInitiative,
  serializeScene,
  serializeSceneForPlayers,
  touchCampaign,
} from "../serialize";
import { loadSceneVisibilityState } from "../tokenEvents";
import { room, gmRoom } from "../rooms";
import { clearUndoOffer, offerUndo } from "../undo";
import {
  broadcastInitiative,
  broadcastSceneDrawings,
  broadcastSceneTemplates,
  emitSceneVisibilityChange,
  ensureState,
  requireGm,
  sceneBelongs,
  sendError,
} from "../socket";
import type { SocketHandlerContext } from "./context";

/** Fog, scenes, spell area templates, walls, props, and drawings. */
export function registerSceneHandlers({ io, app, socket, on }: SocketHandlerContext): void {
  on("fog:update", ({ campaignId, sceneId, cells, mode }) => {
    if (!requireGm(socket, campaignId)) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    if (!Array.isArray(cells) || cells.length > 5000) return;
    if (mode !== "reveal" && mode !== "hide" && mode !== "replace") return;
    // Broadcast exactly the cells that were stored so every client stays in
    // step with the server copy.
    const validCells = cells.filter(
      (cell): cell is string => typeof cell === "string" && /^-?\d+,-?\d+$/.test(cell)
    );
    const beforeVisibilityState = loadSceneVisibilityState(sceneId);
    const current = new Set(parseJson<string[]>(scene.fog_revealed, []));
    if (mode === "replace") current.clear();
    for (const cell of validCells) {
      if (mode === "hide") current.delete(cell);
      else current.add(cell);
    }
    db.prepare("UPDATE scenes SET fog_revealed = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify([...current]),
      now(),
      sceneId
    );
    if (scene.visible !== 0) {
      io.to(room(campaignId)).emit("fog:updated", { sceneId, cells: validCells, mode });
      emitSceneVisibilityChange(
        io,
        campaignId,
        beforeVisibilityState,
        loadSceneVisibilityState(sceneId)
      );
    } else {
      io.to(gmRoom(campaignId)).emit("fog:updated", { sceneId, cells: validCells, mode });
    }
    touchCampaign(campaignId);
  });

  on("fog:reveal-all", ({ campaignId, sceneId }) => {
    if (!requireGm(socket, campaignId)) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    const beforeVisibilityState = loadSceneVisibilityState(sceneId);
    const cells = sceneFogCells(scene.width, scene.height, scene.grid_size);
    db.prepare("UPDATE scenes SET fog_revealed = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(cells),
      now(),
      sceneId
    );
    if (scene.visible !== 0) {
      io.to(room(campaignId)).emit("fog:updated", { sceneId, cells: [], mode: "all" });
      emitSceneVisibilityChange(
        io,
        campaignId,
        beforeVisibilityState,
        loadSceneVisibilityState(sceneId)
      );
    } else {
      io.to(gmRoom(campaignId)).emit("fog:updated", { sceneId, cells: [], mode: "all" });
    }
    touchCampaign(campaignId);
  });

  on("scene:activate", ({ campaignId, sceneId }, ack) => {
    if (!requireGm(socket, campaignId)) {
      ack?.({ ok: false, error: "Only the GM can change scenes." });
      return;
    }
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) {
      ack?.({ ok: false, error: "That scene no longer exists." });
      return;
    }
    if (scene.visible === 0) {
      ack?.({
        ok: false,
        error: "Make the scene visible to players before activating it.",
      });
      return;
    }
    const state = ensureState(campaignId);
    const previousSceneId = state.active_scene_id;
    db.prepare(
      "UPDATE campaign_state SET active_scene_id = ?, updated_at = ? WHERE campaign_id = ?"
    ).run(sceneId, now(), campaignId);
    if (previousSceneId && previousSceneId !== sceneId) {
      offerUndo(app, campaignId, {
        kind: "scene-activate",
        label: "scene switch",
        fromSceneId: previousSceneId,
        toSceneId: sceneId,
      });
    }
    io.to(room(campaignId)).emit("scene:activated", { sceneId });
    touchCampaign(campaignId);
    ack?.({ ok: true });
  });

  on("scene:update", ({ campaignId, scene }) => {
    if (!requireGm(socket, campaignId)) return;
    const row = db
      .prepare("SELECT * FROM scenes WHERE id = ? AND campaign_id = ?")
      .get(scene.id, campaignId) as SceneRow | undefined;
    if (!row) return;
    const name = scene.name === undefined ? row.name : safeString(scene.name, row.name, 80);
    const fogEnabled = scene.fogEnabled === undefined ? row.fog_enabled : scene.fogEnabled ? 1 : 0;
    const gridSize =
      scene.gridSize === undefined
        ? row.grid_size
        : clamp(safeInt(scene.gridSize, row.grid_size, 20, 300), 20, 300);
    const mapLayers =
      scene.mapLayers === undefined
        ? row.map_layers
        : scene.mapLayers === null
          ? null
          : JSON.stringify(normalizeMapLayers(scene.mapLayers, SIMPLE_MAP_LAYERS));
    const beforeVisibilityState = loadSceneVisibilityState(scene.id);
    db.prepare(
      "UPDATE scenes SET name = ?, fog_enabled = ?, grid_size = ?, map_layers = ?, updated_at = ? WHERE id = ?"
    ).run(name, fogEnabled, gridSize, mapLayers, now(), scene.id);
    const updated = db.prepare("SELECT * FROM scenes WHERE id = ?").get(scene.id) as SceneRow;
    if (updated.visible !== 0) {
      io.to(room(campaignId))
        .except(gmRoom(campaignId))
        .emit("scene:updated", serializeSceneForPlayers(updated));
      emitSceneVisibilityChange(
        io,
        campaignId,
        beforeVisibilityState,
        loadSceneVisibilityState(scene.id)
      );
    }
    io.to(gmRoom(campaignId)).emit("scene:updated", serializeScene(updated));
    touchCampaign(campaignId);
  });

  on("scene:create", ({ campaignId, scene }, ack) => {
    if (!requireGm(socket, campaignId)) {
      ack?.(null);
      return;
    }
    const id = newId("scene");
    const ts = now();
    const width = clamp(safeInt(scene.width, 1600, 100, 10_000), 100, 10_000);
    const height = clamp(safeInt(scene.height, 1000, 100, 10_000), 100, 10_000);
    const grid = clamp(safeInt(scene.gridSize, 70, 20, 300), 20, 300);
    const visible = scene.visible !== false;
    const mapLayers =
      scene.mapLayers === undefined || scene.mapLayers === null
        ? null
        : JSON.stringify(normalizeMapLayers(scene.mapLayers, SIMPLE_MAP_LAYERS));
    const order = db
      .prepare("SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM scenes WHERE campaign_id = ?")
      .get(campaignId) as { next: number };
    db.prepare(
      `INSERT INTO scenes (id, campaign_id, name, image_url, width, height, grid_size, grid_offset_x, grid_offset_y, fog_enabled, fog_revealed, map_layers, visible, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1, '[]', ?, ?, ?, ?, ?)`
    ).run(
      id,
      campaignId,
      safeString(scene.name, "New Scene", 80),
      scene.imageUrl ? safeString(scene.imageUrl, "", 500) : null,
      width,
      height,
      grid,
      mapLayers,
      visible ? 1 : 0,
      order.next,
      ts,
      ts
    );
    const row = db.prepare("SELECT * FROM scenes WHERE id = ?").get(id) as SceneRow;
    const serialized = serializeScene(row);
    if (visible) {
      io.to(room(campaignId))
        .except(gmRoom(campaignId))
        .emit("scene:created", serializeSceneForPlayers(row));
    }
    io.to(gmRoom(campaignId)).emit("scene:created", serialized);
    ack?.(serialized);
    touchCampaign(campaignId);
  });

  on("scene:delete", ({ campaignId, sceneId }) => {
    if (!requireGm(socket, campaignId)) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    const state = ensureState(campaignId);
    const wasActive = state.active_scene_id === sceneId;
    db.prepare("DELETE FROM scenes WHERE id = ?").run(sceneId);
    const remaining = db
      .prepare(
        "SELECT id FROM scenes WHERE campaign_id = ? AND visible = 1 ORDER BY sort_order ASC LIMIT 1"
      )
      .get(campaignId) as { id: string } | undefined;
    if (wasActive) {
      db.prepare(
        "UPDATE campaign_state SET active_scene_id = ?, updated_at = ? WHERE campaign_id = ?"
      ).run(remaining?.id ?? null, now(), campaignId);
      if (remaining) io.to(room(campaignId)).emit("scene:activated", { sceneId: remaining.id });
    }
    // Scenes cascade to their tokens, so any initiative entry for that scene
    // or for a now-deleted token is a ghost. Remove it before broadcasting.
    const remainingTokenIds = new Set(
      (
        db
          .prepare(
            "SELECT id FROM tokens WHERE scene_id IN (SELECT id FROM scenes WHERE campaign_id = ?)"
          )
          .all(campaignId) as { id: string }[]
      ).map((row) => row.id)
    );
    const entries = serializeInitiative(JSON.parse(state.initiative || "[]")).filter(
      (entry) =>
        entry.sceneId !== sceneId && (!entry.tokenId || remainingTokenIds.has(entry.tokenId))
    );
    const turnIndex = Math.max(0, Math.min(state.turn_index, Math.max(0, entries.length - 1)));
    db.prepare(
      "UPDATE campaign_state SET initiative = ?, turn_index = ?, updated_at = ? WHERE campaign_id = ?"
    ).run(JSON.stringify(entries), turnIndex, now(), campaignId);
    if (scene.visible !== 0) {
      io.to(room(campaignId)).emit("scene:deleted", { sceneId });
    } else {
      io.to(gmRoom(campaignId)).emit("scene:deleted", { sceneId });
    }
    broadcastInitiative(io, campaignId, ensureState(campaignId));
    clearUndoOffer(app, campaignId);
    touchCampaign(campaignId);
  });

  on("scene:reorder", ({ campaignId, sceneIds }) => {
    if (!requireGm(socket, campaignId)) return;
    const rows = db.prepare("SELECT id FROM scenes WHERE campaign_id = ?").all(campaignId) as {
      id: string;
    }[];
    const existing = new Set(rows.map((row) => row.id));
    if (
      sceneIds.length !== rows.length ||
      new Set(sceneIds).size !== sceneIds.length ||
      !sceneIds.every((id) => existing.has(id))
    ) {
      return;
    }
    const ts = now();
    const update = db.prepare(
      "UPDATE scenes SET sort_order = ?, updated_at = ? WHERE id = ? AND campaign_id = ?"
    );
    sceneIds.forEach((id, index) => update.run(index, ts, id, campaignId));
    const scenes = db
      .prepare("SELECT * FROM scenes WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC")
      .all(campaignId) as SceneRow[];
    io.to(gmRoom(campaignId)).emit("scenes:reordered", scenes.map(serializeScene));
    io.to(room(campaignId))
      .except(gmRoom(campaignId))
      .emit(
        "scenes:reordered",
        scenes.filter((scene) => scene.visible !== 0).map(serializeSceneForPlayers)
      );
    touchCampaign(campaignId);
  });

  on("template:add", ({ campaignId, sceneId, template }) => {
    const role = getCampaignRole(campaignId, socket.data.user.id);
    if (!role) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    if (role !== "gm" && scene.visible === 0) {
      sendError(socket, "That scene is GM-only.");
      return;
    }
    const normalized = normalizeAoeTemplate(template);
    if (!normalized) return;
    // Players can place their own visible spell areas. Hidden areas and
    // clearing the whole layer remain GM tools.
    if (role !== "gm") normalized.hidden = false;
    normalized.id = normalized.id ?? newId("aoe");
    normalized.casterUserId = socket.data.user.id;
    const currentRound = ensureState(campaignId).round;
    if (normalized.sustained) {
      normalized.placedRound = normalized.placedRound ?? Math.max(1, currentRound);
      normalized.maxDurationRounds =
        normalized.maxDurationRounds ?? normalized.durationRounds ?? null;
      const maxRound = normalized.maxDurationRounds
        ? normalized.placedRound + normalized.maxDurationRounds - 1
        : null;
      normalized.expiresRound =
        normalized.expiresRound ??
        (maxRound ? Math.min(maxRound, currentRound + 1) : currentRound + 1);
    } else if (normalized.transient && normalized.expiresRound === null) {
      normalized.expiresRound = Math.max(1, currentRound);
    } else if (
      normalized.expiresRound === null &&
      normalized.durationRounds !== null &&
      normalized.durationRounds !== undefined
    ) {
      normalized.expiresRound = Math.max(1, currentRound + normalized.durationRounds - 1);
    }
    const templates = [...normalizeAoeTemplates(parseJson(scene.templates, [])), normalized].slice(
      -20
    );
    db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(templates),
      now(),
      sceneId
    );
    broadcastSceneTemplates(io, campaignId, sceneId, templates);
    touchCampaign(campaignId);
  });

  on("template:sustain", ({ campaignId, sceneId, templateId }) => {
    const role = getCampaignRole(campaignId, socket.data.user.id);
    if (!role) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    if (role !== "gm" && scene.visible === 0) {
      sendError(socket, "That scene is GM-only.");
      return;
    }
    const templates = normalizeAoeTemplates(parseJson(scene.templates, []));
    const target = templates.find((entry) => entry.id === templateId);
    if (!target || !target.sustained) return;
    if (role !== "gm" && target.casterUserId !== socket.data.user.id) return;
    const currentRound = ensureState(campaignId).round;
    const placedRound = target.placedRound ?? Math.max(1, currentRound);
    target.expiresRound = nextSustainedExpiry(placedRound, target.maxDurationRounds, currentRound);
    db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(templates),
      now(),
      sceneId
    );
    broadcastSceneTemplates(io, campaignId, sceneId, templates);
    touchCampaign(campaignId);
  });

  on("template:remove", ({ campaignId, sceneId, templateId }) => {
    const role = getCampaignRole(campaignId, socket.data.user.id);
    if (!role) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    if (role !== "gm" && scene.visible === 0) {
      sendError(socket, "That scene is GM-only.");
      return;
    }
    const templates = normalizeAoeTemplates(parseJson(scene.templates, []));
    const target = templates.find((entry) => entry.id === templateId);
    if (!target) return;
    if (role !== "gm" && target.casterUserId !== socket.data.user.id) return;
    const kept = templates.filter((entry) => entry.id !== templateId);
    if (role === "gm") {
      offerUndo(app, campaignId, {
        kind: "templates",
        label: "remove area",
        sceneId,
        templates: [target],
      });
    }
    db.prepare("UPDATE scenes SET templates = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(kept),
      now(),
      sceneId
    );
    broadcastSceneTemplates(io, campaignId, sceneId, kept);
    touchCampaign(campaignId);
  });

  on("template:clear", ({ campaignId, sceneId }) => {
    if (!requireGm(socket, campaignId)) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    const templates = normalizeAoeTemplates(parseJson(scene.templates, []));
    if (templates.length) {
      offerUndo(app, campaignId, {
        kind: "templates",
        label: "clear areas",
        sceneId,
        templates,
      });
    }
    db.prepare("UPDATE scenes SET templates = '[]', updated_at = ? WHERE id = ?").run(
      now(),
      sceneId
    );
    broadcastSceneTemplates(io, campaignId, sceneId, []);
    touchCampaign(campaignId);
  });

  on("scene:walls", ({ campaignId, sceneId, walls }) => {
    if (!requireGm(socket, campaignId)) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    const beforeVisibilityState = loadSceneVisibilityState(sceneId);
    const normalized = normalizeWalls(walls).map((wall) => ({
      ...wall,
      x1: clamp(wall.x1, 0, scene.width),
      y1: clamp(wall.y1, 0, scene.height),
      x2: clamp(wall.x2, 0, scene.width),
      y2: clamp(wall.y2, 0, scene.height),
    }));
    db.prepare("UPDATE scenes SET walls = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(normalized),
      now(),
      sceneId
    );
    if (scene.visible !== 0) {
      io.to(room(campaignId))
        .except(gmRoom(campaignId))
        .emit("scene:walls", {
          sceneId,
          walls: normalized.filter((wall) => !wall.hidden),
        });
      emitSceneVisibilityChange(
        io,
        campaignId,
        beforeVisibilityState,
        loadSceneVisibilityState(sceneId)
      );
    }
    io.to(gmRoom(campaignId)).emit("scene:walls", { sceneId, walls: normalized });
    touchCampaign(campaignId);
  });

  on("scene:props", ({ campaignId, sceneId, props }) => {
    if (!requireGm(socket, campaignId)) return;
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    const normalized = normalizeSceneProps(props).map((prop) => ({
      ...prop,
      x: clamp(prop.x, 0, scene.width),
      y: clamp(prop.y, 0, scene.height),
    }));
    db.prepare("UPDATE scenes SET props = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(normalized),
      now(),
      sceneId
    );
    if (scene.visible !== 0) {
      io.to(room(campaignId))
        .except(gmRoom(campaignId))
        .emit("scene:props", {
          sceneId,
          props: normalized.filter((prop) => prop.visible),
        });
    }
    io.to(gmRoom(campaignId)).emit("scene:props", { sceneId, props: normalized });
    touchCampaign(campaignId);
  });

  on("drawing:add", ({ campaignId, sceneId, drawing }, ack) => {
    const role = getCampaignRole(campaignId, socket.data.user.id);
    if (!role) {
      sendError(socket, "You're not a member of that campaign.");
      ack?.(null);
      return;
    }
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) {
      ack?.(null);
      return;
    }
    if (role !== "gm" && scene.visible === 0) {
      sendError(socket, "That scene is GM-only.");
      ack?.(null);
      return;
    }
    const drawings = normalizeSceneDrawings(
      parseJson(scene.drawings, []),
      scene.width,
      scene.height
    );
    if (drawings.length >= DRAWING_LIMIT) {
      sendError(socket, "This scene has reached the drawing limit. Clear some drawings first.");
      ack?.(null);
      return;
    }
    const normalized = normalizeSceneDrawing(
      {
        ...drawing,
        id: newId("drawing"),
        ownerId: socket.data.user.id,
        ownerName: socket.data.user.displayName,
        createdAt: now(),
      },
      scene.width,
      scene.height
    );
    if (!normalized) {
      sendError(socket, "That drawing was invalid.");
      ack?.(null);
      return;
    }
    const next = [...drawings, normalized];
    db.prepare("UPDATE scenes SET drawings = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(next),
      now(),
      sceneId
    );
    broadcastSceneDrawings(io, campaignId, sceneId, next);
    touchCampaign(campaignId);
    ack?.(normalized);
  });

  on("drawing:erase", ({ campaignId, sceneId, drawingId }) => {
    const role = getCampaignRole(campaignId, socket.data.user.id);
    if (!role) {
      sendError(socket, "You're not a member of that campaign.");
      return;
    }
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    if (role !== "gm" && scene.visible === 0) {
      sendError(socket, "That scene is GM-only.");
      return;
    }
    const drawings = normalizeSceneDrawings(
      parseJson(scene.drawings, []),
      scene.width,
      scene.height
    );
    const target = drawings.find((drawing) => drawing.id === drawingId);
    if (!target) return;
    if (
      !canEraseDrawing(
        target,
        socket.data.user.id,
        getCampaignRole(campaignId, socket.data.user.id) === "gm"
      )
    ) {
      sendError(socket, "You can only erase your own drawings.");
      return;
    }
    const next = drawings.filter((drawing) => drawing.id !== drawingId);
    if (role === "gm") {
      offerUndo(app, campaignId, {
        kind: "drawings",
        label: "erase drawing",
        sceneId,
        drawings: [target],
      });
    }
    db.prepare("UPDATE scenes SET drawings = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(next),
      now(),
      sceneId
    );
    broadcastSceneDrawings(io, campaignId, sceneId, next);
    touchCampaign(campaignId);
  });

  on("drawing:clear", ({ campaignId, sceneId, scope }) => {
    const role = getCampaignRole(campaignId, socket.data.user.id);
    if (!role) {
      sendError(socket, "You're not a member of that campaign.");
      return;
    }
    const scene = sceneBelongs(sceneId, campaignId);
    if (!scene) return;
    if (role !== "gm" && scene.visible === 0) {
      sendError(socket, "That scene is GM-only.");
      return;
    }
    const isGm = role === "gm";
    if (scope === "all" && !isGm) {
      sendError(socket, "Only the GM can clear the whole drawing layer.");
      return;
    }
    const drawings = normalizeSceneDrawings(
      parseJson(scene.drawings, []),
      scene.width,
      scene.height
    );
    const removed =
      scope === "all"
        ? drawings
        : drawings.filter((drawing) => drawing.ownerId === socket.data.user.id);
    const next =
      scope === "all" ? [] : drawings.filter((drawing) => drawing.ownerId !== socket.data.user.id);
    if (isGm && removed.length) {
      offerUndo(app, campaignId, {
        kind: "drawings",
        label: scope === "all" ? "clear drawings" : "clear my drawings",
        sceneId,
        drawings: removed,
      });
    }
    db.prepare("UPDATE scenes SET drawings = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(next),
      now(),
      sceneId
    );
    broadcastSceneDrawings(io, campaignId, sceneId, next);
    touchCampaign(campaignId);
  });
}
