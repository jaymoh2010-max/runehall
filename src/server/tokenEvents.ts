import type { FastifyInstance } from "fastify";
import {
  tokenBroadcaster,
  type BroadcastTarget,
  type TokenBroadcast,
} from "../shared/tokenBroadcast";
import { tokenVisibleInFog } from "../shared/fogVisibility";
import { effectiveMapLayers, normalizeMapLayers, SIMPLE_MAP_LAYERS } from "../shared/mapLayers";
import {
  normalizeAmbientLight,
  normalizePartyVisionScope,
  normalizeTokenVisionMode,
} from "../shared/lighting";
import { normalizeWalls } from "../shared/walls";
import { normalizeSceneLights } from "../shared/sceneLights";
import { playerVisibleTokenIds, type PlayerVisionScene } from "../shared/playerVision";
import type { MapLayerSettings, Token } from "../shared/types";
import { db, type SceneRow, type TokenRow } from "./db";
import { parseJson } from "./util";

export {
  tokenBroadcaster,
  type BroadcastTarget,
  type TokenBroadcast,
} from "../shared/tokenBroadcast";

export interface SceneVisibilityState {
  scene: SceneRow;
  tokens: TokenRow[];
  layers: MapLayerSettings;
}

/** Scenes marked GM-only must never target the player room, even for tokens. */
export function sceneVisible(sceneId: string): boolean {
  const row = db.prepare("SELECT visible FROM scenes WHERE id = ?").get(sceneId) as
    { visible: number } | undefined;
  return row ? Number(row.visible) !== 0 : false;
}

export function campaignMapLayers(campaignId: string): MapLayerSettings {
  const row = db
    .prepare("SELECT map_layers_enabled, map_layers FROM campaigns WHERE id = ?")
    .get(campaignId) as { map_layers_enabled: number; map_layers: string } | undefined;
  if (!row) return SIMPLE_MAP_LAYERS;
  return effectiveMapLayers(
    row.map_layers_enabled === undefined ? true : Number(row.map_layers_enabled) !== 0,
    normalizeMapLayers(parseJson(row.map_layers, SIMPLE_MAP_LAYERS), SIMPLE_MAP_LAYERS),
    null
  );
}

function effectiveLayers(
  campaignId: string,
  scene: SceneRow,
  layers?: MapLayerSettings
): MapLayerSettings {
  if (layers) return layers;
  const row = db
    .prepare("SELECT map_layers_enabled, map_layers FROM campaigns WHERE id = ?")
    .get(campaignId) as { map_layers_enabled: number; map_layers: string } | undefined;
  if (!row) return SIMPLE_MAP_LAYERS;
  return effectiveMapLayers(
    row.map_layers_enabled === undefined ? true : Number(row.map_layers_enabled) !== 0,
    normalizeMapLayers(parseJson(row.map_layers, SIMPLE_MAP_LAYERS), SIMPLE_MAP_LAYERS),
    scene.map_layers
      ? normalizeMapLayers(parseJson(scene.map_layers, SIMPLE_MAP_LAYERS), SIMPLE_MAP_LAYERS)
      : null
  );
}

export function sceneLayersFor(campaignId: string, scene: SceneRow): MapLayerSettings {
  return effectiveLayers(campaignId, scene);
}

function sceneVision(scene: SceneRow): PlayerVisionScene {
  return {
    width: scene.width,
    height: scene.height,
    gridSize: scene.grid_size,
    gridOffsetX: scene.grid_offset_x,
    gridOffsetY: scene.grid_offset_y,
    fogEnabled: Number(scene.fog_enabled) !== 0,
    revealed: parseJson<string[]>(scene.fog_revealed, []),
    walls: normalizeWalls(parseJson(scene.walls, [])),
    lights: normalizeSceneLights(parseJson(scene.lights ?? "[]", [])),
    losEnabled: Number(scene.los_enabled) !== 0,
    ambientLight: normalizeAmbientLight(scene.ambient_light),
    visionScope: normalizePartyVisionScope(scene.vision_scope),
    visible: Number(scene.visible) !== 0,
  };
}

function visionToken(row: TokenRow) {
  return {
    id: row.id,
    sceneId: row.scene_id,
    x: row.x,
    y: row.y,
    size: row.size,
    hidden: Number(row.hidden) !== 0,
    ownerId: row.owner_id,
    characterId: row.character_id,
    visionRadius: Number(row.vision_radius ?? 60),
    lightRadius: Number(row.light_radius ?? 0),
    visionMode: normalizeTokenVisionMode(row.vision_mode),
  };
}

export function loadSceneVisibilityState(
  sceneId: string,
  layersOverride?: MapLayerSettings
): SceneVisibilityState | null {
  const scene = db.prepare("SELECT * FROM scenes WHERE id = ?").get(sceneId) as
    SceneRow | undefined;
  if (!scene) return null;
  const tokens = db
    .prepare("SELECT * FROM tokens WHERE scene_id = ? ORDER BY sort_order ASC, created_at ASC")
    .all(sceneId) as TokenRow[];
  return {
    scene,
    tokens,
    layers: effectiveLayers(scene.campaign_id, scene, layersOverride),
  };
}

export function loadCampaignSceneStates(campaignId: string): SceneVisibilityState[] {
  const scenes = db
    .prepare("SELECT * FROM scenes WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC")
    .all(campaignId) as SceneRow[];
  return scenes.map((scene) => {
    const tokens = db
      .prepare("SELECT * FROM tokens WHERE scene_id = ? ORDER BY sort_order ASC, created_at ASC")
      .all(scene.id) as TokenRow[];
    return {
      scene,
      tokens,
      layers: effectiveLayers(campaignId, scene),
    };
  });
}

export function visibleTokenIdsForState(state: SceneVisibilityState, userId: string): Set<string> {
  return playerVisibleTokenIds(
    sceneVision(state.scene),
    state.tokens.map(visionToken),
    state.layers,
    userId
  );
}

export function visibleTokenIdsForScene(
  scene: SceneRow,
  tokens: TokenRow[],
  layers: MapLayerSettings,
  userId: string
): Set<string> {
  return playerVisibleTokenIds(sceneVision(scene), tokens.map(visionToken), layers, userId);
}

export function playerUserIds(campaignId: string): string[] {
  const rows = db
    .prepare(
      "SELECT user_id FROM campaign_members WHERE campaign_id = ? AND role = 'player' ORDER BY user_id ASC"
    )
    .all(campaignId) as { user_id: string }[];
  return rows.map((row) => row.user_id);
}

export function playerUserIdsForScene(scene: SceneRow): string[] {
  return playerUserIds(scene.campaign_id);
}

/** Replace or add one token row inside a visibility snapshot. */
export function withTokenRows(
  state: SceneVisibilityState,
  replacements: TokenRow[],
  options: { remove?: string[] } = {}
): SceneVisibilityState {
  const removed = new Set(options.remove ?? []);
  const byId = new Map(state.tokens.map((row) => [row.id, row]));
  for (const row of replacements) byId.set(row.id, row);
  for (const id of removed) byId.delete(id);
  return { ...state, tokens: [...byId.values()] };
}

export function tokenAudienceTarget(campaignId: string, token: Token): BroadcastTarget {
  const scene = db.prepare("SELECT * FROM scenes WHERE id = ?").get(token.sceneId) as
    SceneRow | undefined;
  if (!scene || scene.campaign_id !== campaignId) return "gm";
  const tokens = db
    .prepare("SELECT * FROM tokens WHERE scene_id = ? ORDER BY sort_order ASC, created_at ASC")
    .all(token.sceneId) as TokenRow[];
  const existing = tokens.find((row) => row.id === token.id);
  const replacement = {
    ...(existing ?? ({} as TokenRow)),
    id: token.id,
    scene_id: token.sceneId,
    owner_id: token.ownerId,
    hidden: token.hidden ? 1 : 0,
    x: token.x,
    y: token.y,
    size: token.size,
    character_id: token.characterId,
    vision_radius: token.visionRadius,
    light_radius: token.lightRadius,
    vision_mode: token.visionMode,
  } as TokenRow;
  const state: SceneVisibilityState = {
    scene,
    tokens: [...tokens.filter((row) => row.id !== token.id), replacement],
    layers: effectiveLayers(scene.campaign_id, scene),
  };
  const ids = playerUserIds(scene.campaign_id);
  const visible = ids.filter((userId) => visibleTokenIdsForState(state, userId).has(token.id));
  return targetForVisiblePlayers(visible, ids);
}

export function tokenEventsFor(app: FastifyInstance, campaignId: string) {
  return tokenBroadcaster(
    (event, payload, target = "all") => app.broadcastCampaign(campaignId, event, payload, target),
    sceneVisible,
    tokenVisibleToPlayers,
    {
      audienceFor: (token) => tokenAudienceTarget(campaignId, token),
      previousAudienceFor: (token) => tokenAudienceTarget(campaignId, token),
    }
  );
}

export function targetForVisiblePlayers(
  visibleUserIds: string[],
  allPlayerUserIds: string[]
): BroadcastTarget {
  if (!visibleUserIds.length) return "gm";
  if (allPlayerUserIds.length > 0 && visibleUserIds.length >= allPlayerUserIds.length) {
    const all = new Set(allPlayerUserIds);
    if (visibleUserIds.every((id) => all.has(id))) return "players";
  }
  if (visibleUserIds.length === 1) return { user: visibleUserIds[0] };
  return { users: [...visibleUserIds] };
}

/** A fog-hidden token is GM-only until a player can actually see its cell. */
export function tokenVisibleToPlayers(token: Pick<Token, "sceneId" | "x" | "y" | "size">): boolean {
  const scene = db
    .prepare(
      "SELECT visible, fog_enabled, fog_revealed, grid_size, grid_offset_x, grid_offset_y FROM scenes WHERE id = ?"
    )
    .get(token.sceneId) as
    | {
        visible: number;
        fog_enabled: number;
        fog_revealed: string;
        grid_size: number;
        grid_offset_x: number;
        grid_offset_y: number;
      }
    | undefined;
  if (!scene || Number(scene.visible) === 0) return false;
  if (!scene.fog_enabled) return true;
  return tokenVisibleInFog(
    {
      fogEnabled: true,
      revealed: parseJson(scene.fog_revealed, []),
      gridSize: scene.grid_size,
      gridOffsetX: scene.grid_offset_x,
      gridOffsetY: scene.grid_offset_y,
    },
    token
  );
}

export function tokenVisibleToPlayersByRow(token: {
  scene_id: string;
  x: number;
  y: number;
  size: number;
}): boolean {
  return tokenVisibleToPlayers({
    sceneId: token.scene_id,
    x: token.x,
    y: token.y,
    size: token.size,
  });
}

/**
 * Token ids that must be omitted from a specific player's payloads: hidden
 * tokens, tokens on GM-only scenes, and tokens outside that player's live
 * fog/LOS/lighting view. A player still sees their own token in fog, matching
 * the table snapshot.
 */
export function hiddenTokenIdsForPlayer(campaignId: string, userId: string): Set<string> {
  const scenes = db
    .prepare("SELECT * FROM scenes WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC")
    .all(campaignId) as SceneRow[];
  const hidden = new Set<string>();
  for (const scene of scenes) {
    const rows = db.prepare("SELECT * FROM tokens WHERE scene_id = ?").all(scene.id) as TokenRow[];
    const state: SceneVisibilityState = {
      scene,
      tokens: rows,
      layers: effectiveLayers(campaignId, scene),
    };
    const visible = visibleTokenIdsForState(state, userId);
    for (const row of rows) {
      if (Number(row.hidden) !== 0 || Number(scene.visible) === 0 || !visible.has(row.id)) {
        hidden.add(row.id);
      }
    }
  }
  return hidden;
}

/** Token ids hidden from every player (used for legacy callers). */
export function hiddenTokenIdsForPlayers(campaignId: string): Set<string> {
  const states = loadCampaignSceneStates(campaignId);
  const players = playerUserIds(campaignId);
  const hidden = new Set<string>();
  if (!players.length) {
    for (const state of states) {
      for (const row of state.tokens) hidden.add(row.id);
    }
    return hidden;
  }
  for (const state of states) {
    const visibleByPlayer = players.map((userId) => visibleTokenIdsForState(state, userId));
    for (const row of state.tokens) {
      if (!visibleByPlayer.some((visible) => visible.has(row.id))) hidden.add(row.id);
    }
  }
  return hidden;
}

export function visiblePlayerIdsForStateToken(
  state: SceneVisibilityState,
  tokenId: string,
  token?: Pick<TokenRow, "owner_id" | "hidden" | "x" | "y" | "size" | "scene_id">
): string[] {
  const allPlayers = playerUserIds(state.scene.campaign_id);
  if (!allPlayers.length) return [];
  const probeState = token
    ? withTokenRows(state, [
        {
          ...(state.tokens.find((row) => row.id === tokenId) ?? ({} as TokenRow)),
          id: tokenId,
          scene_id: token.scene_id,
          owner_id: token.owner_id,
          hidden: token.hidden,
          x: token.x,
          y: token.y,
          size: token.size,
        } as TokenRow,
      ])
    : state;
  return allPlayers.filter((userId) => visibleTokenIdsForState(probeState, userId).has(tokenId));
}

export function visiblePlayerIdsForTokenRow(
  campaignId: string,
  token: TokenRow,
  state?: SceneVisibilityState | null
): string[] {
  const loaded = state ?? loadSceneVisibilityState(token.scene_id);
  if (!loaded || loaded.scene.campaign_id !== campaignId) return [];
  return visiblePlayerIdsForStateToken(loaded, token.id, token);
}

export function tokenPlayerAudience(
  campaignId: string,
  token: TokenRow,
  state?: SceneVisibilityState | null
): BroadcastTarget {
  const loaded = state ?? loadSceneVisibilityState(token.scene_id);
  if (!loaded) return "gm";
  return targetForVisiblePlayers(
    visiblePlayerIdsForStateToken(loaded, token.id, token),
    playerUserIds(campaignId)
  );
}
