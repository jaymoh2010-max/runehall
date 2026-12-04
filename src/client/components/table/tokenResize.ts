/** Grid footprint limits shared by the token panel and the map resize handle. */
export const TOKEN_SIZE_MIN = 1;
export const TOKEN_SIZE_MAX = 6;

export interface TokenResizePoint {
  x: number;
  y: number;
}

/**
 * Convert a pointer position into a square token footprint in grid cells.
 * Tokens resize around their centre, so the farthest axis from the centre
 * decides the size. Values snap to whole cells and stay within the same range
 * the server accepts for `token:update`.
 */
export function tokenSizeFromPointer(input: {
  pointer: TokenResizePoint;
  center: TokenResizePoint;
  gridSize: number;
  min?: number;
  max?: number;
}): number {
  const gridSize = Math.max(1, input.gridSize);
  const min = Math.max(1, Math.round(input.min ?? TOKEN_SIZE_MIN));
  const max = Math.max(min, Math.round(input.max ?? TOKEN_SIZE_MAX));
  const halfExtent = Math.max(
    Math.abs(input.pointer.x - input.center.x),
    Math.abs(input.pointer.y - input.center.y)
  );
  const cells = Math.round((halfExtent * 2) / gridSize);
  return Math.max(min, Math.min(max, cells));
}
