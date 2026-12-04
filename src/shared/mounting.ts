import { tokenBounds } from "./collision";
import type { Token } from "./types";

/** The token fields needed to decide whether one token may ride another. */
export interface MountToken {
  id: string;
  name: string;
  sceneId: string;
  size: number;
  ownerId: string | null;
  mountedOnId?: string | null;
}

/**
 * Returns a player-facing reason why `rider` cannot mount `mount`, or null when
 * the pairing is allowed. Mounts must be player tokens at least one size
 * category larger, and neither token may already be part of another mount
 * pair.
 */
export function mountBlockReason(
  rider: MountToken,
  mount: MountToken,
  tokens: readonly MountToken[]
): string | null {
  if (rider.id === mount.id) return `${rider.name} can't ride itself.`;
  if (rider.sceneId !== mount.sceneId) return "Both tokens must be on the same scene.";
  if (!mount.ownerId) return `${mount.name} isn't a player token.`;
  if (mount.mountedOnId) return `${mount.name} is already riding another token.`;
  if (mount.size < rider.size + 1) {
    return `${mount.name} isn't at least one size larger than ${rider.name}.`;
  }
  if (tokens.some((token) => token.id !== rider.id && token.mountedOnId === mount.id)) {
    return `${mount.name} already carries a rider.`;
  }
  if (tokens.some((token) => token.id !== mount.id && token.mountedOnId === rider.id)) {
    return `${rider.name} is already carrying a rider.`;
  }
  return null;
}

/**
 * Token whose footprint contains a scene point. Mounted riders are skipped so
 * dropping onto a mount always targets the mount, not the rider drawn over it.
 * Later tokens win because they render on top.
 */
export function tokenAtPoint(
  tokens: readonly Token[],
  x: number,
  y: number,
  gridSize: number,
  excludeIds: ReadonlySet<string> = new Set()
): Token | null {
  for (let index = tokens.length - 1; index >= 0; index--) {
    const token = tokens[index];
    if (excludeIds.has(token.id) || token.mountedOnId) continue;
    const bounds = tokenBounds(token, token.x, token.y, gridSize);
    if (x > bounds.x1 && x < bounds.x2 && y > bounds.y1 && y < bounds.y2) return token;
  }
  return null;
}
