import { describe, expect, it } from "vitest";
import {
  effectiveMapLayers,
  legacySceneMapLayers,
  normalizeMapLayers,
  SIMPLE_MAP_LAYERS,
  TACTICAL_MAP_LAYERS,
} from "../src/shared/mapLayers";

describe("map layer settings", () => {
  it("normalizes only booleans and falls back safely", () => {
    expect(normalizeMapLayers({ walls: true, props: "yes", lighting: 1 })).toEqual({
      walls: true,
      props: false,
      lighting: false,
      collision: false,
    });
    expect(normalizeMapLayers(null)).toEqual(SIMPLE_MAP_LAYERS);
    expect(normalizeMapLayers({ props: true }, TACTICAL_MAP_LAYERS)).toMatchObject({
      walls: true,
      props: true,
      lighting: true,
      collision: false,
    });
  });

  it("turns every layer off when the campaign master switch is off", () => {
    expect(effectiveMapLayers(false, TACTICAL_MAP_LAYERS, TACTICAL_MAP_LAYERS)).toEqual(
      SIMPLE_MAP_LAYERS
    );
  });

  it("uses campaign defaults when a scene inherits", () => {
    expect(effectiveMapLayers(true, TACTICAL_MAP_LAYERS, null)).toEqual(TACTICAL_MAP_LAYERS);
  });

  it("lets a scene override the campaign defaults", () => {
    expect(
      effectiveMapLayers(true, TACTICAL_MAP_LAYERS, {
        walls: false,
        props: true,
        lighting: false,
        collision: true,
      })
    ).toEqual({ walls: false, props: true, lighting: false, collision: true });
  });

  it("derives layers for scenes imported from pre-layer archives", () => {
    expect(
      legacySceneMapLayers({
        losEnabled: true,
        wallCollision: true,
        ambientLight: "dim",
        visionScope: "per-player",
        props: [{ id: "crate" }],
      })
    ).toEqual({ walls: true, props: true, lighting: true, collision: true });
    expect(legacySceneMapLayers({ walls: [{ id: "wall" }] })).toEqual({
      walls: true,
      props: false,
      lighting: true,
      collision: false,
    });
    expect(legacySceneMapLayers({})).toEqual(SIMPLE_MAP_LAYERS);
    expect(legacySceneMapLayers({ props: [] })).toEqual(SIMPLE_MAP_LAYERS);
  });
});
