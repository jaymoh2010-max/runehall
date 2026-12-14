import type { FastifyInstance } from "fastify";
import { tokenBroadcaster, type TokenBroadcast } from "../shared/tokenBroadcast";
import { tokenVisibleInFog } from "../shared/fogVisibility";
import type { Token } from "../shared/types";
import { db } from "./db";
import { parseJson } from "./util";

export {
  tokenBroadcaster,
  type BroadcastTarget,
  type TokenBroadcast,
} from "../shared/tokenBroadcast";

/** Scenes marked GM-only must never target the player room, even for tokens. */
export function sceneVisible(sceneId: string): boolean {
  const row = db.prepare("SELECT visible FROM scenes WHERE id = ?").get(sceneId) as
    { visible: number } | undefined;
  return row ? Number(row.visible) !== 0 : false;
}

export function tokenEventsFor(app: FastifyInstance, campaignId: string) {
  return tokenBroadcaster(
    (event, payload, target = "all") => app.broadcastCampaign(campaignId, event, payload, target),
    sceneVisible,
    tokenVisibleToPlayers
  );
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
