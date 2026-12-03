export type FogMode = "reveal" | "hide";
export type FogBrushShape = "grid" | "circle";

/** Available brush spans in grid cells. Circle spans are diameters. */
export const FOG_BRUSH_SIZES: Record<FogBrushShape, readonly number[]> = {
  grid: [1, 3, 5],
  circle: [3, 5, 7, 9],
};

/** Keep the selected brush span valid when switching between grid and circle. */
export function clampFogBrushSize(shape: FogBrushShape, size: number): number {
  const sizes = FOG_BRUSH_SIZES[shape];
  let best = sizes[0];
  for (const candidate of sizes) {
    if (Math.abs(candidate - size) < Math.abs(best - size)) best = candidate;
  }
  return best;
}

/** Human-readable span for the toolbar, using 5-ft grid cells. */
export function fogBrushLabel(shape: FogBrushShape, size: number): string {
  if (shape === "grid") return `${size}×${size}`;
  return `${size * 5} ft`;
}

/**
 * Cells covered by a fog brush centered on a grid cell. The grid brush fills
 * a square; the circle brush keeps cells whose centres fall inside a circle of
 * the selected diameter.
 */
export function fogBrushCells(
  centerX: number,
  centerY: number,
  size: number,
  shape: FogBrushShape,
  cols: number,
  rows: number
): string[] {
  const span = Math.max(1, Math.round(size));
  const radius = Math.floor((span - 1) / 2);
  const circleLimit = shape === "circle" ? (span * span) / 4 : null;
  const cells: string[] = [];
  for (let x = centerX - radius; x <= centerX + radius; x++) {
    if (x < 0 || x >= cols) continue;
    for (let y = centerY - radius; y <= centerY + radius; y++) {
      if (y < 0 || y >= rows) continue;
      if (circleLimit !== null) {
        const dx = x - centerX;
        const dy = y - centerY;
        if (dx * dx + dy * dy > circleLimit) continue;
      }
      cells.push(`${x},${y}`);
    }
  }
  return cells;
}
