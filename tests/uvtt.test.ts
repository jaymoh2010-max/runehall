import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  defaultUvttImportOptions,
  parseUvtt,
  uvttGridSettings,
  uvttMapLayers,
  uvttSceneImportData,
  uvttUsesDynamicLighting,
  type UvttImport,
} from "../src/shared/uvtt";
import { normalizeSceneLights } from "../src/shared/sceneLights";

const fixtureText = fs.readFileSync(path.resolve("tests/fixtures/uvtt-sample.dd2vtt"), "utf8");

function minimalUvtt(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = JSON.parse(fixtureText) as Record<string, unknown>;
  return {
    ...base,
    line_of_sight: [],
    objects_line_of_sight: [],
    portals: [],
    lights: [],
    environment: { baked_lighting: false, ambient_light: "ffffffff" },
    ...overrides,
  };
}

describe("Universal VTT parsing", () => {
  it("imports the sample map with calibrated grid, walls, doors, and lights", () => {
    const parsed = parseUvtt(fixtureText);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const map = parsed.map;
    expect(map.format).toBe(0.3);
    expect(map.width).toBe(300);
    expect(map.height).toBe(200);
    expect(map.gridSize).toBe(50);
    expect(map.gridOffsetX).toBe(0);
    expect(map.gridOffsetY).toBe(0);
    expect(map.mapSize).toEqual({ x: 6, y: 4 });
    expect(map.ambientLight).toBe("darkness");
    expect(map.bakedLighting).toBe(false);
    expect(map.stats).toMatchObject({
      walls: 5,
      doors: 2,
      lights: 2,
      lineOfSight: 2,
      objects: 1,
      portals: 2,
      lightsInFile: 2,
    });
    expect(map.walls).toHaveLength(7);
    const firstWall = map.walls[0]!;
    expect(firstWall).toMatchObject({
      kind: "wall",
      hidden: false,
      x1: 25,
      y1: 25,
      x2: 175,
      y2: 25,
    });
    const doors = map.walls.filter((wall) => wall.kind === "door");
    expect(doors).toHaveLength(2);
    expect(doors[0]).toMatchObject({ open: false, x1: 175, y1: 25, x2: 225, y2: 25 });
    expect(doors[1]).toMatchObject({ open: true, x1: 100, y1: 100, x2: 150, y2: 100 });
    expect(map.lights).toHaveLength(2);
    expect(map.lights[0]).toMatchObject({
      id: "uvtt_light_1",
      x: 75,
      y: 75,
      brightRadius: 75,
      dimRadius: 150,
      color: "#cd7b39",
      intensity: 0.8,
      shadows: true,
    });
    expect(map.lights[1]).toMatchObject({
      x: 250,
      y: 150,
      brightRadius: 50,
      dimRadius: 100,
      color: "#ffffff",
      intensity: 1,
      shadows: false,
    });
    expect(map.image.mimeType).toBe("image/png");
    expect(map.image.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(map.image.bytes).toBeGreaterThan(5000);
    expect(map.warnings).toEqual([]);
  });

  it("accepts data URLs and raw base64, and derives ambient light from baked flags or color", () => {
    const base = JSON.parse(fixtureText) as Record<string, unknown>;
    const raw = minimalUvtt({
      image: `data:image/png;base64,${base.image as string}`,
      environment: { baked_lighting: true, ambient_light: "ffffffff" },
    });
    const parsed = parseUvtt(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.map.ambientLight).toBe("bright");
      expect(parsed.map.bakedLighting).toBe(true);
      expect(parsed.map.walls).toHaveLength(0);
      expect(parsed.map.lights).toHaveLength(0);
      expect(uvttMapLayers(parsed.map)).toEqual({
        walls: false,
        props: false,
        lighting: false,
        collision: false,
      });
      expect(uvttUsesDynamicLighting(parsed.map)).toBe(false);
    }
    const dim = parseUvtt(
      minimalUvtt({
        environment: { baked_lighting: false, ambient_light: "ff666666" },
      })
    );
    expect(dim.ok && dim.map.ambientLight).toBe("dim");
    const dark = parseUvtt(
      minimalUvtt({
        environment: { baked_lighting: false, ambient_light: "ff222222" },
      })
    );
    expect(dark.ok && dark.map.ambientLight).toBe("darkness");
  });

  it("applies map_origin offsets and maps UVTT layers for automatic import", () => {
    const shifted = parseUvtt(
      minimalUvtt({
        resolution: {
          map_origin: { x: 0.5, y: 0.5 },
          map_size: { x: 4, y: 3 },
          pixels_per_grid: 50,
        },
        line_of_sight: [
          [
            { x: 1.5, y: 1.5 },
            { x: 2.5, y: 1.5 },
          ],
        ],
        lights: [
          {
            position: { x: 1.5, y: 1.5 },
            range: 2,
            intensity: 1,
            color: "ffff8800",
            shadows: true,
          },
        ],
      })
    );
    expect(shifted.ok).toBe(true);
    if (!shifted.ok) return;
    expect(shifted.map.width).toBe(200);
    expect(shifted.map.height).toBe(150);
    expect(shifted.map.gridOffsetX).toBe(25);
    expect(shifted.map.gridOffsetY).toBe(25);
    expect(shifted.map.walls[0]).toMatchObject({ x1: 50, y1: 50, x2: 100, y2: 50 });
    expect(shifted.map.lights[0]).toMatchObject({
      x: 50,
      y: 50,
      dimRadius: 100,
      brightRadius: 50,
      color: "#ff8800",
    });
    expect(shifted.map.ambientLight).toBe("darkness");
    expect(uvttMapLayers(shifted.map)).toEqual({
      walls: true,
      props: false,
      lighting: true,
      collision: false,
    });
    expect(uvttUsesDynamicLighting(shifted.map)).toBe(true);
  });

  it("skips malformed geometry, warns, and enforces the wall limit", () => {
    const manyWalls = Array.from({ length: 600 }, (_, index) => [
      { x: 0.5, y: 0.5 },
      { x: 0.5 + ((index % 5) + 1) * 0.1, y: 0.5 },
    ]);
    const parsed = parseUvtt(
      minimalUvtt({
        line_of_sight: [[{ x: 0.5, y: 0.5 }], ...manyWalls],
        portals: [{ position: { x: 1, y: 1 }, bounds: [] }],
        lights: [
          { position: { x: 1, y: 1 }, range: 0, intensity: 1, color: "ffffffff" },
          { position: { x: 2, y: 2 }, range: 2, intensity: 1, color: "ffffffff" },
        ],
      })
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.map.walls.length).toBe(500);
    expect(parsed.map.stats.skipped).toBeGreaterThanOrEqual(2);
    expect(parsed.map.warnings.some((warning) => /limited to 500/.test(warning))).toBe(true);
    expect(parsed.map.warnings.some((warning) => /zero-range/.test(warning))).toBe(true);
  });

  it("lets the GM opt out of grid, walls, doors, lights, ambient light, layers, and collision", () => {
    const parsed = parseUvtt(fixtureText);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const defaults = defaultUvttImportOptions(parsed.map);
    expect(defaults).toEqual({
      grid: true,
      walls: false,
      doors: false,
      lights: false,
      ambient: false,
      layers: false,
      collision: false,
    });
    const simple = uvttSceneImportData(parsed.map, defaults);
    expect(simple).toEqual({
      walls: [],
      lights: [],
      ambientLight: "bright",
      losEnabled: false,
      wallCollision: false,
      mapLayers: { walls: false, props: false, lighting: false, collision: false },
    });
    const allOptions = {
      grid: true,
      walls: true,
      doors: true,
      lights: true,
      ambient: true,
      layers: true,
      collision: false,
    };
    const imported = uvttSceneImportData(parsed.map, allOptions);
    expect(imported.walls).toHaveLength(7);
    expect(imported.lights).toHaveLength(2);
    expect(imported.ambientLight).toBe("darkness");
    expect(imported.losEnabled).toBe(true);
    expect(imported.wallCollision).toBe(false);
    expect(imported.mapLayers).toEqual({
      walls: true,
      props: false,
      lighting: true,
      collision: false,
    });
    expect(uvttGridSettings(parsed.map, true)).toEqual({
      gridSize: 50,
      gridOffsetX: 0,
      gridOffsetY: 0,
    });
    expect(uvttGridSettings(parsed.map, false)).toEqual({
      gridSize: 70,
      gridOffsetX: 0,
      gridOffsetY: 0,
    });

    const plain = uvttSceneImportData(parsed.map, {
      grid: false,
      walls: false,
      doors: false,
      lights: false,
      ambient: false,
      layers: false,
      collision: true,
    });
    expect(plain).toEqual({
      walls: [],
      lights: [],
      ambientLight: "bright",
      losEnabled: false,
      wallCollision: false,
      mapLayers: { walls: false, props: false, lighting: false, collision: false },
    });

    const doorsOnly = uvttSceneImportData(parsed.map, {
      ...allOptions,
      walls: false,
      doors: true,
      lights: false,
      ambient: false,
    });
    expect(doorsOnly.walls).toHaveLength(2);
    expect(doorsOnly.walls.every((wall) => wall.kind === "door")).toBe(true);
    expect(doorsOnly.lights).toEqual([]);
    expect(doorsOnly.ambientLight).toBe("bright");

    const colliding = uvttSceneImportData(parsed.map, { ...allOptions, collision: true });
    expect(colliding.wallCollision).toBe(true);
    expect(colliding.mapLayers.collision).toBe(true);
  });

  it("rejects invalid JSON, resolution, grid, and embedded image data", () => {
    expect(parseUvtt("not json")).toMatchObject({ ok: false });
    expect(parseUvtt({})).toMatchObject({ ok: false });
    const base = JSON.parse(fixtureText) as Record<string, unknown>;
    expect(
      parseUvtt({
        ...base,
        resolution: { map_size: { x: 6, y: 4 }, pixels_per_grid: 10, map_origin: { x: 0, y: 0 } },
      }).ok
    ).toBe(false);
    expect(parseUvtt({ ...base, resolution: { pixels_per_grid: 50 } }).ok).toBe(false);
    expect(parseUvtt({ ...base, image: "" }).ok).toBe(false);
    expect(parseUvtt({ ...base, image: Buffer.from("not an image").toString("base64") }).ok).toBe(
      false
    );
    expect(parseUvtt({ ...base, image: "!!!not-base64!!!" }).ok).toBe(false);
    expect(
      parseUvtt({ ...base, resolution: { map_size: { x: 1, y: 1 }, pixels_per_grid: 50 } }).ok
    ).toBe(false);
  });
});

describe("scene lights normalization", () => {
  it("limits, clamps, and deduplicates stored scene lights", () => {
    expect(
      normalizeSceneLights([
        { id: "a", x: 10, y: 20, brightRadius: 30, dimRadius: 60, color: "#FF0000", intensity: 5 },
        { id: "a", x: 99, y: 99, brightRadius: 10, dimRadius: 20 },
        { id: "", x: 1, y: 1, brightRadius: 5, dimRadius: 10 },
        { id: "zero", x: 1, y: 1, brightRadius: 0, dimRadius: 0 },
        { id: "flip", x: 1, y: 1, brightRadius: 80, dimRadius: 40, shadows: false },
      ])
    ).toEqual([
      {
        id: "a",
        x: 10,
        y: 20,
        brightRadius: 30,
        dimRadius: 60,
        color: "#ff0000",
        intensity: 2,
        shadows: true,
      },
      {
        id: "flip",
        x: 1,
        y: 1,
        brightRadius: 40,
        dimRadius: 40,
        color: "#ffd27d",
        intensity: 1,
        shadows: false,
      },
    ]);
    expect(normalizeSceneLights(null)).toEqual([]);
  });
});
