import type { MapLayerSettings } from "./types";

export const SIMPLE_MAP_LAYERS: MapLayerSettings = {
  walls: false,
  props: false,
  lighting: false,
  collision: false,
};

/** Built-in tactical maps opt in to walls/props/lighting; collision stays opt-in. */
export const TACTICAL_MAP_LAYERS: MapLayerSettings = {
  walls: true,
  props: true,
  lighting: true,
  collision: false,
};

/**
 * Accept only booleans from persisted JSON or a client payload. Missing keys
 * fall back to the supplied defaults, which keeps old data safe.
 */
export function normalizeMapLayers(
  value: unknown,
  fallback: MapLayerSettings = SIMPLE_MAP_LAYERS
): MapLayerSettings {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    walls: typeof record.walls === "boolean" ? record.walls : fallback.walls,
    props: typeof record.props === "boolean" ? record.props : fallback.props,
    lighting: typeof record.lighting === "boolean" ? record.lighting : fallback.lighting,
    collision: typeof record.collision === "boolean" ? record.collision : fallback.collision,
  };
}

/**
 * Resolve the layers a scene actually uses. The campaign master switch wins;
 * otherwise a scene override replaces the campaign defaults.
 */
export function effectiveMapLayers(
  campaignEnabled: boolean,
  campaignDefaults: MapLayerSettings,
  sceneOverride: MapLayerSettings | null
): MapLayerSettings {
  if (!campaignEnabled) return SIMPLE_MAP_LAYERS;
  const source = sceneOverride ?? campaignDefaults;
  return {
    walls: source.walls,
    props: source.props,
    lighting: source.lighting,
    collision: source.collision,
  };
}
