import type { FastifyInstance } from "fastify";
import { tokenBroadcaster, type BroadcastTarget } from "../shared/tokenBroadcast";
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

type CampaignLayerRow = { map_layers_enabled: number; map_layers: string } | undefined;

function campaignLayerRow(campaignId: string): CampaignLayerRow {
  return db
    .prepare("SELECT map_layers_enabled, map_layers FROM campaigns WHERE id = ?")
    .get(campaignId) as CampaignLayerRow;
}

function effectiveLayers(
  campaignId: string,
  scene: SceneRow,
  layers?: MapLayerSettings,
  campaignRow?: CampaignLayerRow
): MapLayerSettings {
  if (layers) return layers;
  const row = campaignRow ?? campaignLayerRow(campaignId);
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

/**
 * Parsed vision inputs per scene row. Rows are fresh objects per query, so a
 * WeakMap entry lives exactly as long as one loaded state, which is what lets
 * one broadcast reuse the parsed fog/walls/lights for every player.
 */
const sceneVisionCache = new WeakMap<SceneRow, PlayerVisionScene>();
const visionTokensCache = new WeakMap<TokenRow[], ReturnType<typeof visionToken>[]>();

function sceneVision(scene: SceneRow): PlayerVisionScene {
  const cached = sceneVisionCache.get(scene);
  if (cached) return cached;
  const parsed = parseSceneVision(scene);
  sceneVisionCache.set(scene, parsed);
  return parsed;
}

function visionTokens(rows: TokenRow[]): ReturnType<typeof visionToken>[] {
  const cached = visionTokensCache.get(rows);
  if (cached) return cached;
  const mapped = rows.map(visionToken);
  visionTokensCache.set(rows, mapped);
  return mapped;
}

function parseSceneVision(scene: SceneRow): PlayerVisionScene {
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

/**
 * Every scene in a campaign with its tokens, in two queries total (not one
 * token query per scene) and one campaign map-layer lookup.
 */
export function loadCampaignSceneStates(campaignId: string): SceneVisibilityState[] {
  const scenes = db
    .prepare("SELECT * FROM scenes WHERE campaign_id = ? ORDER BY sort_order ASC, created_at ASC")
    .all(campaignId) as SceneRow[];
  if (!scenes.length) return [];
  const tokenRows = db
    .prepare(
      `SELECT tokens.* FROM tokens
       JOIN scenes ON scenes.id = tokens.scene_id
       WHERE scenes.campaign_id = ?
       ORDER BY tokens.sort_order ASC, tokens.created_at ASC`
    )
    .all(campaignId) as TokenRow[];
  const tokensByScene = new Map<string, TokenRow[]>();
  for (const row of tokenRows) {
    const list = tokensByScene.get(row.scene_id);
    if (list) list.push(row);
    else tokensByScene.set(row.scene_id, [row]);
  }
  const campaignRow = campaignLayerRow(campaignId);
  return scenes.map((scene) => ({
    scene,
    tokens: tokensByScene.get(scene.id) ?? [],
    layers: effectiveLayers(campaignId, scene, undefined, campaignRow),
  }));
}

export function visibleTokenIdsForState(state: SceneVisibilityState, userId: string): Set<string> {
  return playerVisibleTokenIds(
    sceneVision(state.scene),
    visionTokens(state.tokens),
    state.layers,
    userId
  );
}

export function playerUserIds(campaignId: string): string[] {
  const rows = db
    .prepare(
      "SELECT user_id FROM campaign_members WHERE campaign_id = ? AND role = 'player' ORDER BY user_id ASC"
    )
    .all(campaignId) as { user_id: string }[];
  return rows.map((row) => row.user_id);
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

/**
 * Token ids that must be omitted from a specific player's payloads: hidden
 * tokens, tokens on GM-only scenes, and tokens outside that player's live
 * fog/LOS/lighting view. A player still sees their own token in fog, matching
 * the table snapshot.
 */
/**
 * Token ids a player can't see anywhere in the campaign. Pass `states` from
 * `loadCampaignSceneStates` when checking several players, so the scenes and
 * tokens are loaded and parsed once instead of once per player.
 */
export function hiddenTokenIdsForPlayer(
  campaignId: string,
  userId: string,
  states: SceneVisibilityState[] = loadCampaignSceneStates(campaignId)
): Set<string> {
  const hidden = new Set<string>();
  for (const state of states) {
    const sceneHidden = Number(state.scene.visible) === 0;
    // A GM-only scene hides everything; skip the vision pass entirely.
    const visible = sceneHidden ? null : visibleTokenIdsForState(state, userId);
    for (const row of state.tokens) {
      if (sceneHidden || Number(row.hidden) !== 0 || !visible!.has(row.id)) {
        hidden.add(row.id);
      }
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
