export const MAP_TILE_SIZE = 1024;
export const MAP_TILE_OVERSCAN_PX = 160;

export interface MapTile {
  id: string;
  column: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SceneViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function positiveSize(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Split a scene image into deterministic scene-pixel tiles. */
export function mapTilesFor(
  sceneWidth: number,
  sceneHeight: number,
  tileSize = MAP_TILE_SIZE
): MapTile[] {
  const width = positiveSize(sceneWidth);
  const height = positiveSize(sceneHeight);
  const size = Math.max(64, Math.round(positiveSize(tileSize) || MAP_TILE_SIZE));
  if (!width || !height) return [];
  const tiles: MapTile[] = [];
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      const column = Math.floor(x / size);
      const row = Math.floor(y / size);
      tiles.push({
        id: `map-tile-${column}-${row}`,
        column,
        row,
        x,
        y,
        width: Math.min(size, width - x),
        height: Math.min(size, height - y),
      });
    }
  }
  return tiles;
}

/**
 * Convert the camera's screen-space viewport into scene coordinates, with an
 * optional overscan margin (also in screen pixels) so tiles mount just before
 * they scroll into view.
 */
export function visibleSceneRect(
  panX: number,
  panY: number,
  zoom: number,
  viewportWidth: number,
  viewportHeight: number,
  overscanPx = MAP_TILE_OVERSCAN_PX
): SceneViewportRect {
  const scale = Math.max(0.01, Number.isFinite(zoom) ? zoom : 1);
  const width = positiveSize(viewportWidth);
  const height = positiveSize(viewportHeight);
  const margin = Math.max(0, Number.isFinite(overscanPx) ? overscanPx : 0);
  const left = (-panX - margin) / scale;
  const top = (-panY - margin) / scale;
  return {
    left: left === 0 ? 0 : left,
    top: top === 0 ? 0 : top,
    width: (width + margin * 2) / scale,
    height: (height + margin * 2) / scale,
  };
}

/** Return only tiles that touch the visible viewport rect. */
export function visibleMapTiles(tiles: MapTile[], viewport: SceneViewportRect): MapTile[] {
  if (!Number.isFinite(viewport.width) || viewport.width <= 0) return tiles;
  if (!Number.isFinite(viewport.height) || viewport.height <= 0) return tiles;
  const right = viewport.left + viewport.width;
  const bottom = viewport.top + viewport.height;
  return tiles.filter(
    (tile) =>
      tile.x + tile.width >= viewport.left &&
      tile.x <= right &&
      tile.y + tile.height >= viewport.top &&
      tile.y <= bottom
  );
}
