import type { FastifyInstance } from "fastify";
import type { TypedServer } from "./socket";
import { getUser } from "./access";
import { gmRoom, campaignUserRoom } from "./rooms";
import { redactTokenForPlayers } from "../shared/tokenVisibility";
import { serializeToken } from "./serialize";
import type { TokenRow } from "./db";
import {
  loadSceneVisibilityState,
  playerUserIds,
  visibleTokenIdsForState,
  withTokenRows,
  type SceneVisibilityState,
} from "./tokenEvents";

export type TokenChange =
  | { kind: "created"; row: TokenRow }
  | { kind: "updated"; row: TokenRow }
  | {
      kind: "moved";
      row: TokenRow;
      payload?: { tokenId: string; sceneId: string; x: number; y: number };
    }
  | { kind: "deleted"; row: TokenRow; payload?: { tokenId: string; sceneId?: string } };

function tokenPayload(row: TokenRow) {
  const owner = row.owner_id ? getUser(row.owner_id) : null;
  return serializeToken(row, owner?.display_name ?? undefined);
}

/**
 * Broadcast a set of token changes plus every per-player visibility change
 * caused by the scene/token state transition.
 *
 * The GM receives raw events. Each player only receives create/update/move
 * events for tokens visible in their own fog/LOS/lighting view, and receives
 * delete/create events when a token enters or leaves that view.
 */
export function emitSceneTokenChanges(
  io: TypedServer,
  campaignId: string,
  before: SceneVisibilityState | null,
  after: SceneVisibilityState | null,
  changes: TokenChange[] = []
): boolean {
  const sceneId = after?.scene.id ?? before?.scene.id;
  if (!sceneId) return false;
  let visibilityChanged = false;

  for (const change of changes) {
    if (change.kind === "created") {
      io.to(gmRoom(campaignId)).emit("token:created", tokenPayload(change.row));
    } else if (change.kind === "updated") {
      io.to(gmRoom(campaignId)).emit("token:updated", tokenPayload(change.row));
    } else if (change.kind === "moved") {
      io.to(gmRoom(campaignId)).emit(
        "token:moved",
        change.payload ?? {
          tokenId: change.row.id,
          sceneId: change.row.scene_id,
          x: change.row.x,
          y: change.row.y,
        }
      );
    } else {
      io.to(gmRoom(campaignId)).emit("token:deleted", {
        tokenId: change.payload?.tokenId ?? change.row.id,
        sceneId: change.payload?.sceneId ?? change.row.scene_id,
      });
    }
  }

  const players = playerUserIds(campaignId);
  if (!players.length) return visibilityChanged;
  const afterRows = new Map((after?.tokens ?? []).map((row) => [row.id, row]));

  for (const userId of players) {
    const beforeIds = before ? visibleTokenIdsForState(before, userId) : new Set<string>();
    const afterIds = after ? visibleTokenIdsForState(after, userId) : new Set<string>();
    const userRoomName = campaignUserRoom(campaignId, userId);

    for (const tokenId of beforeIds) {
      if (afterIds.has(tokenId)) continue;
      visibilityChanged = true;
      io.to(userRoomName).emit("token:deleted", { tokenId, sceneId });
    }
    for (const tokenId of afterIds) {
      if (beforeIds.has(tokenId)) continue;
      const row = afterRows.get(tokenId);
      if (!row) continue;
      visibilityChanged = true;
      io.to(userRoomName).emit("token:created", redactTokenForPlayers(tokenPayload(row)));
    }
    for (const change of changes) {
      const tokenId = change.row.id;
      if (!afterIds.has(tokenId) || !beforeIds.has(tokenId)) continue;
      if (change.kind === "updated") {
        const row = afterRows.get(tokenId) ?? change.row;
        io.to(userRoomName).emit("token:updated", redactTokenForPlayers(tokenPayload(row)));
      } else if (change.kind === "moved") {
        io.to(userRoomName).emit(
          "token:moved",
          change.payload ?? {
            tokenId: change.row.id,
            sceneId: change.row.scene_id,
            x: change.row.x,
            y: change.row.y,
          }
        );
      }
    }
  }
  return visibilityChanged;
}

function ioFromApp(app: FastifyInstance): TypedServer | null {
  return (app.io as unknown as TypedServer | null) ?? null;
}

export function emitTokenCreatedFromApp(
  app: FastifyInstance,
  campaignId: string,
  row: TokenRow
): void {
  const io = ioFromApp(app);
  if (!io) return;
  const after = loadSceneVisibilityState(row.scene_id);
  if (!after) return;
  const before = withTokenRows(after, [], { remove: [row.id] });
  emitSceneTokenChanges(io, campaignId, before, after, [{ kind: "created", row }]);
}

export function emitTokenUpdatedFromApp(
  app: FastifyInstance,
  campaignId: string,
  beforeRow: TokenRow,
  afterRow: TokenRow
): void {
  const io = ioFromApp(app);
  if (!io) return;
  const after = loadSceneVisibilityState(afterRow.scene_id);
  if (!after) return;
  const beforeScene = beforeRow.scene_id === afterRow.scene_id ? after.scene : null;
  const beforeTokens = after.tokens.some((row) => row.id === beforeRow.id)
    ? after.tokens.map((row) => (row.id === beforeRow.id ? beforeRow : row))
    : [...after.tokens, beforeRow];
  const before = beforeScene ? { ...after, scene: beforeScene, tokens: beforeTokens } : null;
  emitSceneTokenChanges(io, campaignId, before, after, [{ kind: "updated", row: afterRow }]);
}

export function emitTokenDeletedFromApp(
  app: FastifyInstance,
  campaignId: string,
  row: TokenRow
): void {
  const io = ioFromApp(app);
  if (!io) return;
  const after = loadSceneVisibilityState(row.scene_id);
  if (!after) return;
  const before = withTokenRows(after, [row]);
  emitSceneTokenChanges(io, campaignId, before, after, [{ kind: "deleted", row }]);
}
