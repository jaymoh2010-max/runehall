import type { Token } from "./types";
import { redactTokenForPlayers } from "./tokenVisibility";

export type BroadcastTarget = "all" | "gm" | "players" | { user: string } | { users: string[] };
export type TokenBroadcast = (event: string, payload: unknown, target?: BroadcastTarget) => void;

type AudienceToken = Pick<Token, "sceneId" | "ownerId" | "hidden" | "x" | "y" | "size">;

export interface TokenBroadcasterOptions {
  /**
   * Server-side visibility resolver. Return the player-room target for a
   * token ("players" for everyone, a user/users object for a subset, or "gm"
   * when no player may receive it). Overrides the boolean visibility callback.
   */
  audienceFor?: (token: Token) => BroadcastTarget;
  /**
   * Resolve the audience a token had before an update, so hide/show
   * transitions only notify players who could actually see it.
   */
  previousAudienceFor?: (token: Token) => BroadcastTarget;
}

/**
 * Token events must not leak hidden tokens, hidden scenes, fog-hidden tokens,
 * or creature defenses to players. Keep the GM fully in sync and make
 * hide/show transitions look like a delete/create to players.
 *
 * When an audience resolver is supplied (the server uses live LOS/lighting),
 * each player only receives events for tokens visible to their own view.
 */
export function tokenBroadcaster(
  broadcast: TokenBroadcast,
  isSceneVisible: (sceneId: string) => boolean = () => true,
  isTokenVisibleToPlayers: (token: Pick<Token, "sceneId" | "x" | "y" | "size">) => boolean = () =>
    true,
  options: TokenBroadcasterOptions = {}
) {
  const fallbackAudience = (token: AudienceToken): BroadcastTarget => {
    if (token.hidden || !isSceneVisible(token.sceneId)) return "gm";
    if (isTokenVisibleToPlayers(token)) return "players";
    return token.ownerId ? { user: token.ownerId } : "gm";
  };
  const audienceFor = (token: Token): BroadcastTarget => {
    if (token.hidden || !isSceneVisible(token.sceneId)) return "gm";
    return options.audienceFor ? options.audienceFor(token) : fallbackAudience(token);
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
      broadcastPlayers("token:created", redactTokenForPlayers(token), audienceFor(token));
    },
    updated(token: Token, previousHidden: boolean, previousToken?: Token): void {
      broadcast("token:updated", token, "gm");
      if (Boolean(previousHidden) === token.hidden) {
        broadcastPlayers("token:updated", redactTokenForPlayers(token), audienceFor(token));
        return;
      }
      if (!isSceneVisible(token.sceneId)) return;
      if (token.hidden) {
        const target =
          previousToken && options.previousAudienceFor
            ? options.previousAudienceFor(previousToken)
            : options.audienceFor && previousToken
              ? audienceFor(previousToken)
              : "players";
        broadcastPlayers("token:deleted", { tokenId: token.id, sceneId: token.sceneId }, target);
      } else {
        broadcastPlayers("token:created", redactTokenForPlayers(token), audienceFor(token));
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
      ownerId: string | null = null,
      token?: Token
    ): void {
      const visibleScene = payload.sceneId ? isSceneVisible(payload.sceneId) : true;
      const target =
        token && options.audienceFor && !hidden && visibleScene
          ? options.audienceFor(token)
          : hidden || !visibleScene
            ? "gm"
            : visibleToPlayers
              ? "all"
              : ownerId
                ? { user: ownerId }
                : "gm";
      broadcastMoveOrDelete("token:deleted", payload, target);
    },
  };
}
