/** Grid dimensions used by fog cell coordinates. */
export function fogGridDimensions(
  width: number,
  height: number,
  gridSize: number
): { cols: number; rows: number } {
  const grid = Math.max(1, gridSize);
  return {
    cols: Math.max(1, Math.ceil(width / grid)),
    rows: Math.max(1, Math.ceil(height / grid)),
  };
}

/** Largest fog grid the scene limits (10,000 × 10,000 at grid 20) can hold. */
export const MAX_SCENE_FOG_CELLS = 250_000;

/** Every fog cell in a scene, used by the GM's Reveal All action. */
export function sceneFogCells(width: number, height: number, gridSize: number): string[] {
  const { cols, rows } = fogGridDimensions(width, height, gridSize);
  const cells: string[] = [];
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      cells.push(`${x},${y}`);
    }
  }
  return cells;
}
