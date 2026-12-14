import type { Scene, Token } from "./types";

type FogScene = Pick<Scene, "fogEnabled" | "revealed" | "gridSize" | "gridOffsetX" | "gridOffsetY">;
type FogToken = Pick<Token, "x" | "y" | "size">;

/**
 * Every fog cell a token's footprint covers. Token positions are centres, so a
 * 2x2 token straddles four cells rather than sitting in a single cell.
 */
export function tokenFootprintCells(scene: FogScene, token: FogToken): string[] {
  const grid = Math.max(1, scene.gridSize);
  const size = Math.max(1, Math.round(token.size || 1));
  const span = size * grid;
  const left = token.x - span / 2;
  const top = token.y - span / 2;
  const startCol = Math.floor((left - scene.gridOffsetX) / grid);
  const endCol = Math.floor((left + span - 0.001 - scene.gridOffsetX) / grid);
  const startRow = Math.floor((top - scene.gridOffsetY) / grid);
  const endRow = Math.floor((top + span - 0.001 - scene.gridOffsetY) / grid);
  const cells: string[] = [];
  for (let col = startCol; col <= endCol; col += 1) {
    for (let row = startRow; row <= endRow; row += 1) {
      cells.push(`${col},${row}`);
    }
  }
  return cells;
}

/**
 * A token is visible to players when it overlaps at least one revealed fog
 * cell, or when fog is disabled. GMs keep seeing every token. The server also
 * uses this before sending a player snapshot so fog-hidden tokens are not
 * leaked through the API.
 */
export function tokenVisibleInFog(scene: FogScene, token: FogToken): boolean {
  if (!scene.fogEnabled) return true;
  const revealed = new Set(scene.revealed);
  if (!revealed.size) return false;
  return tokenFootprintCells(scene, token).some((cell) => revealed.has(cell));
}
