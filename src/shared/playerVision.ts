import type { MapLayerSettings, Scene, Token } from "./types";
import { tokenFootprintCells, tokenVisibleInFog } from "./fogVisibility";
import {
  normalizeAmbientLight,
  normalizePartyVisionScope,
  normalizeTokenVisionMode,
} from "./lighting";
import { computeVision, type VisionPoint } from "./vision";
import type { SceneLight } from "./types";

export type PlayerVisionScene = Pick<
  Scene,
  | "width"
  | "height"
  | "gridSize"
  | "gridOffsetX"
  | "gridOffsetY"
  | "fogEnabled"
  | "revealed"
  | "walls"
  | "losEnabled"
  | "ambientLight"
  | "visionScope"
> & { visible?: boolean; lights?: SceneLight[] };

export type PlayerVisionToken = Pick<
  Token,
  | "id"
  | "sceneId"
  | "x"
  | "y"
  | "size"
  | "hidden"
  | "ownerId"
  | "characterId"
  | "visionRadius"
  | "lightRadius"
  | "visionMode"
>;

/**
 * Compute the token ids a player may receive for one scene. This mirrors the
 * table's fog/LOS/lighting rules on the server so hidden tokens never have to
 * reach a player client at all.
 *
 * - Fog disabled: every non-hidden token is visible.
 * - Manual fog (LOS/lighting layer off): token footprint must touch a revealed
 *   cell, except that a player always sees their own token.
 * - Dynamic LOS: compute party vision from walls, ambient light, token lights,
 *   senses, and vision radii. A token is visible when its footprint intersects
 *   the visible cells (or it belongs to the viewer). Per-player vision uses
 *   only that player's tokens as sight origins.
 */
export function playerVisibleTokenIds(
  scene: PlayerVisionScene,
  tokens: PlayerVisionToken[],
  layers: Pick<MapLayerSettings, "walls" | "lighting">,
  userId: string,
  options: { preview?: boolean } = {}
): Set<string> {
  const visible = new Set<string>();
  if (scene.visible === false) return visible;
  const candidates = tokens.filter((token) => !token.hidden);
  if (!scene.fogEnabled) {
    for (const token of candidates) visible.add(token.id);
    return visible;
  }
  if (!scene.losEnabled || !layers.lighting) {
    for (const token of candidates) {
      if (token.ownerId === userId || tokenVisibleInFog(scene, token)) visible.add(token.id);
    }
    return visible;
  }

  const grid = Math.max(1, scene.gridSize);
  const walls = layers.walls ? scene.walls.filter((wall) => !wall.hidden) : [];
  const perPlayer =
    !options.preview && normalizePartyVisionScope(scene.visionScope) === "per-player";
  const origins: VisionPoint[] = candidates
    .filter((token) => (token.visionRadius ?? 60) > 0)
    .filter((token) =>
      perPlayer ? token.ownerId === userId : Boolean(token.characterId) || token.ownerId === userId
    )
    .map((token) => ({
      x: token.x,
      y: token.y,
      radius: ((token.visionRadius ?? 60) / 5) * grid,
      mode: normalizeTokenVisionMode(token.visionMode),
    }));
  const lights = (
    origins.length === 0
      ? []
      : [
          ...(scene.lights ?? []).map((light) => ({
            x: light.x,
            y: light.y,
            radius: light.brightRadius,
            dimRadius: light.dimRadius,
            shadows: light.shadows,
          })),
          ...candidates
            .filter((token) => (token.lightRadius ?? 0) > 0)
            .map((token) => ({
              x: token.x,
              y: token.y,
              radius: ((token.lightRadius ?? 0) / 5) * grid,
              shadows: true,
            })),
        ]
  ) as { x: number; y: number; radius: number; dimRadius?: number; shadows?: boolean }[];
  const vision = origins.length
    ? computeVision(scene, walls, origins, {
        ambientLight: normalizeAmbientLight(scene.ambientLight),
        lights,
      })
    : null;
  for (const token of candidates) {
    if (
      token.ownerId === userId ||
      (vision && tokenFootprintCells(scene, token).some((cell) => vision.visible.has(cell)))
    ) {
      visible.add(token.id);
    }
  }
  return visible;
}
