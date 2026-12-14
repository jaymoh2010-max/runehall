import type { Token } from "./types";
import { redactTokenForPlayers } from "./tokenVisibility";

export type BroadcastTarget = "all" | "gm" | "players" | { user: string };
export type TokenBroadcast = (event: string, payload: unknown, target?: BroadcastTarget) => void;

type AudienceToken = Pick<Token, "sceneId" | "ownerId" | "hidden" | "x" | "y" | "size">;

/**
 * Token events must not leak hidden tokens, hidden scenes, or creature defenses
 * to players. Keep the GM fully in sync and make hide/show transitions look
 * like a delete/create to players.
 *
 * Fog-hidden tokens are normally GM-only, but a player still sees their own
 * token inside fog in the table snapshot. Send those events to the owner's
 * private room instead of dropping them, so placing or moving your own token
 * stays live without revealing it to the rest of the table.
 */
export function tokenBroadcaster(
  broadcast: TokenBroadcast,
  isSceneVisible: (sceneId: string) => boolean = () => true,
  isTokenVisibleToPlayers: (token: Pick<Token, "sceneId" | "x" | "y" | "size">) => boolean = () =>
    true
) {
  const audience = (token: AudienceToken): BroadcastTarget => {
    if (token.hidden || !isSceneVisible(token.sceneId)) return "gm";
    if (isTokenVisibleToPlayers(token)) return "players";
    return token.ownerId ? { user: token.ownerId } : "gm";
  };
  const broadcastPlayers = (event: string, payload: unknown, target: BroadcastTarget) => {
    if (target !== "gm") broadcast(event, payload, target);
  };
  /** "all" already includes the GM; private targets need a separate GM emit. */
  const broadcastMoveOrDelete = (
    event: string,
    payload: unknown,
    target: BroadcastTarget
  ): void => {
    if (target === "gm" || target === "all") {
      broadcast(event, payload, target);
      return;
    }
    broadcast(event, payload, "gm");
    broadcast(event, payload, target);
  };

  return {
    created(token: Token): void {
      broadcast("token:created", token, "gm");
      broadcastPlayers("token:created", redactTokenForPlayers(token), audience(token));
    },
    updated(token: Token, previousHidden: boolean): void {
      broadcast("token:updated", token, "gm");
      if (Boolean(previousHidden) === token.hidden) {
        broadcastPlayers("token:updated", redactTokenForPlayers(token), audience(token));
        return;
      }
      if (!isSceneVisible(token.sceneId)) return;
      if (token.hidden) {
        broadcast("token:deleted", { tokenId: token.id, sceneId: token.sceneId }, "players");
      } else {
        broadcastPlayers("token:created", redactTokenForPlayers(token), audience(token));
      }
    },
    moved(
      payload: { tokenId: string; sceneId: string; x: number; y: number },
      hidden: boolean,
      visibleToPlayers = true,
      ownerId: string | null = null
    ): void {
      const visibleScene = isSceneVisible(payload.sceneId);
      broadcastMoveOrDelete(
        "token:moved",
        payload,
        hidden || !visibleScene
          ? "gm"
          : visibleToPlayers
            ? "all"
            : ownerId
              ? { user: ownerId }
              : "gm"
      );
    },
    deleted(
      payload: { tokenId: string; sceneId?: string },
      hidden: boolean,
      visibleToPlayers = true,
      ownerId: string | null = null
    ): void {
      const visibleScene = payload.sceneId ? isSceneVisible(payload.sceneId) : true;
      broadcastMoveOrDelete(
        "token:deleted",
        payload,
        hidden || !visibleScene
          ? "gm"
          : visibleToPlayers
            ? "all"
            : ownerId
              ? { user: ownerId }
              : "gm"
      );
    },
  };
}
