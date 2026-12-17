import type { AmbientLight, MapLayerSettings, SceneLight, Wall } from "./types";
import { SCENE_LIGHT_LIMIT } from "./sceneLights";
import { WALL_LIMIT } from "./walls";

export const UVTT_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const MAX_MAP_DIMENSION = 10_000;
const MAX_MAP_PIXELS = 100_000_000;

export interface UvttImportImage {
  base64: string;
  mimeType: string;
  dataUrl: string;
  bytes: number;
}

export interface UvttImportStats {
  /** Imported wall segments (line-of-sight and object blockers). */
  walls: number;
  /** Imported portal segments represented as doors. */
  doors: number;
  /** Imported scene lights. */
  lights: number;
  /** Source polylines/portals/lights seen before limits. */
  lineOfSight: number;
  objects: number;
  portals: number;
  lightsInFile: number;
  skipped: number;
}

export interface UvttImport {
  format: number | null;
  mapOrigin: { x: number; y: number };
  mapSize: { x: number; y: number };
  pixelsPerGrid: number;
  width: number;
  height: number;
  gridSize: number;
  gridOffsetX: number;
  gridOffsetY: number;
  walls: Wall[];
  lights: SceneLight[];
  ambientLight: AmbientLight;
  bakedLighting: boolean;
  image: UvttImportImage;
  stats: UvttImportStats;
  warnings: string[];
}

export type UvttParseResult = { ok: true; map: UvttImport } | { ok: false; error: string };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function point(value: unknown): { x: number; y: number } | null {
  const entry = record(value);
  if (!entry) return null;
  const x = finite(entry.x);
  const y = finite(entry.y);
  return x === null || y === null ? null : { x, y };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeOffset(value: number, gridSize: number): number {
  const remainder = ((value % gridSize) + gridSize) % gridSize;
  const centered = remainder > gridSize / 2 ? remainder - gridSize : remainder;
  return Math.round(centered * 10) / 10;
}

function parseColor(value: unknown): { hex: string; alpha: number } | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  const hex = raw.replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(hex)) return { hex: `#${hex.toLowerCase()}`, alpha: 1 };
  if (/^[0-9a-f]{8}$/i.test(hex)) {
    return {
      hex: `#${hex.slice(2).toLowerCase()}`,
      alpha: Number.parseInt(hex.slice(0, 2), 16) / 255,
    };
  }
  const rgba = raw.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgba) {
    const channel = (input: string) =>
      Math.max(0, Math.min(255, Math.round(Number(input) || 0)))
        .toString(16)
        .padStart(2, "0");
    return {
      hex: `#${channel(rgba[1])}${channel(rgba[2])}${channel(rgba[3])}`,
      alpha: rgba[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(rgba[4]) || 0)),
    };
  }
  return null;
}

function detectImageMime(head: Uint8Array): string | null {
  if (
    head.length >= 8 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a
  ) {
    return "image/png";
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    head.length >= 12 &&
    String.fromCharCode(...head.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...head.subarray(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  if (head.length >= 6) {
    const gif = String.fromCharCode(...head.subarray(0, 6));
    if (gif === "GIF87a" || gif === "GIF89a") return "image/gif";
  }
  if (head.length >= 12 && String.fromCharCode(...head.subarray(4, 8)) === "ftyp") {
    const brand = String.fromCharCode(...head.subarray(8, 12));
    if (["avif", "avis", "mif1", "msf1"].includes(brand)) return "image/avif";
  }
  return null;
}

function decodeEmbeddedImage(
  raw: unknown
): { ok: true; image: UvttImportImage } | { ok: false; error: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    return { ok: false, error: "The UVTT file does not contain an embedded map image." };
  }
  let value = raw.trim();
  const dataUrlMatch = value.match(/^data:([^;,]+);base64,([\s\S]+)$/i);
  if (dataUrlMatch) value = dataUrlMatch[2];
  value = value.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 === 1) {
    return { ok: false, error: "The UVTT embedded image is not valid base64 data." };
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((value.length * 3) / 4) - padding;
  if (bytes <= 0) {
    return { ok: false, error: "The UVTT embedded map image is empty." };
  }
  if (bytes > UVTT_IMAGE_MAX_BYTES) {
    return { ok: false, error: "The UVTT embedded map image is larger than 15 MB." };
  }
  let head: Uint8Array;
  try {
    const chunk = value.slice(0, 32);
    const padded = chunk + "=".repeat((4 - (chunk.length % 4)) % 4);
    const binary = atob(padded);
    head = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return { ok: false, error: "The UVTT embedded image could not be decoded." };
  }
  const mimeType = detectImageMime(head);
  if (!mimeType) {
    return {
      ok: false,
      error: "The UVTT embedded image must be PNG, JPEG, WebP, GIF, or AVIF.",
    };
  }
  const normalized = value + "=".repeat((4 - (value.length % 4)) % 4);
  return {
    ok: true,
    image: {
      base64: normalized,
      mimeType,
      dataUrl: `data:${mimeType};base64,${normalized}`,
      bytes,
    },
  };
}

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
}

export interface UvttImportOptions {
  /** Use the file's grid size and offsets instead of the default grid fields. */
  grid: boolean;
  /** Import line-of-sight and object wall segments. */
  walls: boolean;
  /** Import portals as doors. */
  doors: boolean;
  /** Import map lights. */
  lights: boolean;
  /** Use the file's ambient light instead of bright light. */
  ambient: boolean;
  /** Enable the walls/lighting layers and dynamic line-of-sight for imported data. */
  layers: boolean;
  /** Make imported walls and doors block token movement. */
  collision: boolean;
}

export interface UvttSceneImportData {
  walls: Wall[];
  lights: SceneLight[];
  ambientLight: AmbientLight;
  losEnabled: boolean;
  wallCollision: boolean;
  mapLayers: MapLayerSettings;
}

/**
 * UVTT uploads start simple: the embedded map image and calibrated grid are
 * used, while walls, doors, lights, ambient light, advanced layers, and
 * collision stay opt-in for the GM.
 */
export const SIMPLE_UVTT_IMPORT_OPTIONS: UvttImportOptions = {
  grid: true,
  walls: false,
  doors: false,
  lights: false,
  ambient: false,
  layers: false,
  collision: false,
};

export function defaultUvttImportOptions(
  map: Pick<UvttImport, "stats" | "ambientLight" | "bakedLighting">
): UvttImportOptions {
  void map;
  return { ...SIMPLE_UVTT_IMPORT_OPTIONS };
}

export function uvttGridSettings(
  map: Pick<UvttImport, "gridSize" | "gridOffsetX" | "gridOffsetY">,
  useGrid: boolean
): { gridSize: number; gridOffsetX: number; gridOffsetY: number } {
  return useGrid
    ? { gridSize: map.gridSize, gridOffsetX: map.gridOffsetX, gridOffsetY: map.gridOffsetY }
    : { gridSize: 70, gridOffsetX: 0, gridOffsetY: 0 };
}

export function uvttUsesDynamicLighting(
  map: Pick<UvttImport, "stats" | "ambientLight" | "bakedLighting">
): boolean {
  if (map.stats.walls > 0 || map.stats.doors > 0 || map.stats.lights > 0) return true;
  return !map.bakedLighting && map.ambientLight !== "bright";
}

export function uvttMapLayers(
  map: Pick<UvttImport, "stats" | "ambientLight" | "bakedLighting">
): MapLayerSettings {
  return {
    walls: map.stats.walls > 0 || map.stats.doors > 0,
    props: false,
    lighting: uvttUsesDynamicLighting(map),
    collision: false,
  };
}

export function uvttSceneImportData(
  map: Pick<UvttImport, "walls" | "lights" | "ambientLight">,
  options: UvttImportOptions
): UvttSceneImportData {
  const walls = map.walls.filter((wall) => (wall.kind === "door" ? options.doors : options.walls));
  const lights = options.lights ? map.lights : [];
  const ambientLight = options.ambient ? map.ambientLight : "bright";
  const hasGeometry = walls.length > 0;
  const wallsLayer = options.layers && hasGeometry;
  const lightingLayer =
    options.layers && (hasGeometry || lights.length > 0 || ambientLight !== "bright");
  const collision = options.collision && wallsLayer;
  return {
    walls,
    lights,
    ambientLight,
    losEnabled: lightingLayer,
    wallCollision: collision,
    mapLayers: {
      walls: wallsLayer,
      props: false,
      lighting: lightingLayer,
      collision,
    },
  };
}

export function parseUvtt(raw: unknown): UvttParseResult {
  let source: unknown = raw;
  if (typeof raw === "string") {
    try {
      source = JSON.parse(raw);
    } catch {
      return { ok: false, error: "That file is not valid JSON. Choose a .dd2vtt or .uvtt file." };
    }
  }
  const root = record(source);
  if (!root) {
    return { ok: false, error: "That file is not a Universal VTT map." };
  }
  const resolution = record(root.resolution);
  if (!resolution) {
    return { ok: false, error: "The UVTT file is missing its resolution data." };
  }
  const rawPixelsPerGrid = finite(resolution.pixels_per_grid);
  if (
    rawPixelsPerGrid === null ||
    rawPixelsPerGrid < 20 ||
    rawPixelsPerGrid > 300 ||
    Math.abs(rawPixelsPerGrid - Math.round(rawPixelsPerGrid)) > 0.001
  ) {
    return {
      ok: false,
      error: "UVTT pixels_per_grid must be a whole number between 20 and 300.",
    };
  }
  const pixelsPerGrid = Math.round(rawPixelsPerGrid);
  const mapSize = record(resolution.map_size);
  const mapSizeX = mapSize ? finite(mapSize.x) : null;
  const mapSizeY = mapSize ? finite(mapSize.y) : null;
  if (!mapSizeX || !mapSizeY || mapSizeX <= 0 || mapSizeY <= 0) {
    return { ok: false, error: "UVTT resolution.map_size is missing or invalid." };
  }
  const origin = record(resolution.map_origin);
  const originX = origin ? (finite(origin.x) ?? 0) : 0;
  const originY = origin ? (finite(origin.y) ?? 0) : 0;
  const width = Math.round(mapSizeX * pixelsPerGrid);
  const height = Math.round(mapSizeY * pixelsPerGrid);
  if (
    width < 100 ||
    height < 100 ||
    width > MAX_MAP_DIMENSION ||
    height > MAX_MAP_DIMENSION ||
    width * height > MAX_MAP_PIXELS
  ) {
    return {
      ok: false,
      error: "The UVTT map dimensions are outside the supported scene size (100 to 10,000 pixels).",
    };
  }
  const imageResult = decodeEmbeddedImage(root.image);
  if (!imageResult.ok) return imageResult;

  const warnings: string[] = [];
  const skipped = {
    value: 0,
  };
  const stats: UvttImportStats = {
    walls: 0,
    doors: 0,
    lights: 0,
    lineOfSight: 0,
    objects: 0,
    portals: 0,
    lightsInFile: 0,
    skipped: 0,
  };
  const walls: Wall[] = [];
  const toPixel = (entry: { x: number; y: number }) => ({
    x: clamp((entry.x - originX) * pixelsPerGrid, 0, width),
    y: clamp((entry.y - originY) * pixelsPerGrid, 0, height),
  });
  let wallSequence = 0;
  let wallLimitHit = false;
  const addPolyline = (rawPolyline: unknown, kind: "line" | "object") => {
    if (!Array.isArray(rawPolyline)) {
      skipped.value += 1;
      return;
    }
    if (kind === "line") stats.lineOfSight += 1;
    else stats.objects += 1;
    const points: { x: number; y: number }[] = [];
    for (const entry of rawPolyline) {
      const parsed = point(entry);
      if (parsed) points.push(toPixel(parsed));
    }
    if (points.length < 2) {
      skipped.value += 1;
      return;
    }
    for (let index = 0; index < points.length - 1; index += 1) {
      const from = points[index];
      const to = points[index + 1];
      if (Math.hypot(to.x - from.x, to.y - from.y) < 0.5) continue;
      if (walls.length >= WALL_LIMIT) {
        wallLimitHit = true;
        continue;
      }
      wallSequence += 1;
      walls.push({
        id: `uvtt_wall_${wallSequence}`,
        x1: Math.round(from.x * 10) / 10,
        y1: Math.round(from.y * 10) / 10,
        x2: Math.round(to.x * 10) / 10,
        y2: Math.round(to.y * 10) / 10,
        kind: "wall",
        hidden: false,
      });
    }
  };
  const lineOfSight = Array.isArray(root.line_of_sight) ? root.line_of_sight : [];
  for (const polyline of lineOfSight) addPolyline(polyline, "line");
  const objects = Array.isArray(root.objects_line_of_sight) ? root.objects_line_of_sight : [];
  for (const polyline of objects) addPolyline(polyline, "object");

  const portals = Array.isArray(root.portals) ? root.portals : [];
  let doorSequence = 0;
  for (const rawPortal of portals) {
    stats.portals += 1;
    const portal = record(rawPortal);
    const bounds = portal && Array.isArray(portal.bounds) ? portal.bounds : [];
    const start = bounds.length >= 2 ? point(bounds[0]) : null;
    const end = bounds.length >= 2 ? point(bounds[1]) : null;
    if (!portal || !start || !end) {
      skipped.value += 1;
      continue;
    }
    const from = toPixel(start);
    const to = toPixel(end);
    if (Math.hypot(to.x - from.x, to.y - from.y) < 0.5) {
      skipped.value += 1;
      continue;
    }
    if (walls.length >= WALL_LIMIT) {
      wallLimitHit = true;
      continue;
    }
    doorSequence += 1;
    walls.push({
      id: `uvtt_door_${doorSequence}`,
      x1: Math.round(from.x * 10) / 10,
      y1: Math.round(from.y * 10) / 10,
      x2: Math.round(to.x * 10) / 10,
      y2: Math.round(to.y * 10) / 10,
      kind: "door",
      open: portal.closed === false,
      hidden: false,
    });
  }
  if (wallLimitHit) {
    warnings.push(`Wall geometry was limited to ${WALL_LIMIT} segments.`);
  }

  const rawLights = Array.isArray(root.lights) ? root.lights : [];
  stats.lightsInFile = rawLights.length;
  const lights: SceneLight[] = [];
  let lightSequence = 0;
  for (const rawLight of rawLights) {
    if (lights.length >= SCENE_LIGHT_LIMIT) {
      warnings.push(`Map lights were limited to ${SCENE_LIGHT_LIMIT}.`);
      break;
    }
    const light = record(rawLight);
    if (!light) {
      skipped.value += 1;
      continue;
    }
    const position = point(light.position);
    if (!position) {
      skipped.value += 1;
      continue;
    }
    const rawRange =
      typeof light.range === "number"
        ? light.range
        : record(light.range)
          ? Math.max(finite(record(light.range)!.x) ?? 0, finite(record(light.range)!.y) ?? 0)
          : 0;
    const range = Number.isFinite(rawRange) ? rawRange : 0;
    if (range <= 0) {
      warnings.push("A zero-range light was skipped.");
      skipped.value += 1;
      continue;
    }
    const parsedColor = parseColor(light.color);
    const baseIntensity = clamp(finite(light.intensity) ?? 1, 0, 2);
    const intensity = clamp(baseIntensity * (parsedColor?.alpha ?? 1), 0, 2);
    if (intensity <= 0) {
      skipped.value += 1;
      continue;
    }
    const positionPx = toPixel(position);
    const dimRadius = clamp(range * pixelsPerGrid, 1, 20_000);
    lightSequence += 1;
    lights.push({
      id: `uvtt_light_${lightSequence}`,
      x: Math.round(positionPx.x * 10) / 10,
      y: Math.round(positionPx.y * 10) / 10,
      brightRadius: Math.round((dimRadius / 2) * 10) / 10,
      dimRadius: Math.round(dimRadius * 10) / 10,
      color: parsedColor?.hex ?? "#ffd27d",
      intensity: Math.round(intensity * 100) / 100,
      shadows: light.shadows !== false,
    });
  }

  const environment = record(root.environment) ?? {};
  const bakedLighting = environment.baked_lighting === true;
  let ambientLight: AmbientLight = "bright";
  const ambientColor = parseColor(environment.ambient_light);
  if (bakedLighting) {
    ambientLight = "bright";
    if (lights.length) {
      warnings.push(
        "The map image already has baked lighting; imported lights are stored and use bright ambient light."
      );
    }
  } else if (lights.length) {
    ambientLight = "darkness";
  } else if (ambientColor) {
    const brightness = luminance(ambientColor.hex);
    if (ambientColor.alpha < 0.5 || brightness < 0.35) ambientLight = "darkness";
    else if (brightness < 0.78) ambientLight = "dim";
    else ambientLight = "bright";
  }
  if (skipped.value > 0) {
    warnings.push(`${skipped.value} invalid UVTT geometry item(s) were skipped.`);
  }

  stats.walls = walls.filter((wall) => wall.kind === "wall").length;
  stats.doors = walls.filter((wall) => wall.kind === "door").length;
  stats.lights = lights.length;
  stats.skipped = skipped.value;

  return {
    ok: true,
    map: {
      format: finite(root.format),
      mapOrigin: { x: originX, y: originY },
      mapSize: { x: mapSizeX, y: mapSizeY },
      pixelsPerGrid,
      width,
      height,
      gridSize: pixelsPerGrid,
      gridOffsetX: normalizeOffset(-originX * pixelsPerGrid, pixelsPerGrid),
      gridOffsetY: normalizeOffset(-originY * pixelsPerGrid, pixelsPerGrid),
      walls,
      lights,
      ambientLight,
      bakedLighting,
      image: imageResult.image,
      stats,
      warnings: [...new Set(warnings)],
    },
  };
}
