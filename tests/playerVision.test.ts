import { describe, expect, it } from "vitest";
import { playerVisibleTokenIds, type PlayerVisionToken } from "../src/shared/playerVision";
import type { Scene, Token, Wall } from "../src/shared/types";

const scene = (overrides: Partial<Scene> = {}): Scene => ({
  id: "scene-1",
  campaignId: "campaign-1",
  name: "Crypt",
  imageUrl: null,
  thumbnailUrl: null,
  width: 300,
  height: 200,
  gridSize: 20,
  gridOffsetX: 0,
  gridOffsetY: 0,
  fogEnabled: true,
  revealed: [],
  templates: [],
  walls: [],
  lights: [],
  losEnabled: true,
  wallCollision: false,
  ambientLight: "bright",
  visionScope: "shared",
  props: [],
  drawings: [],
  propCollision: false,
  mapLayers: null,
  visible: true,
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
  ...overrides,
});

const token = (id: string, overrides: Partial<Token> = {}): PlayerVisionToken =>
  ({
    id,
    sceneId: "scene-1",
    x: 50,
    y: 50,
    size: 1,
    hidden: false,
    ownerId: null,
    characterId: null,
    visionRadius: 60,
    lightRadius: 0,
    visionMode: "normal",
    ...overrides,
  }) as PlayerVisionToken;

const wall = (overrides: Partial<Wall> = {}): Wall => ({
  id: "wall-1",
  x1: 100,
  y1: 0,
  x2: 100,
  y2: 200,
  kind: "wall",
  hidden: false,
  ...overrides,
});

const lighting = { walls: true, lighting: true };

describe("server-side player vision", () => {
  it("returns every non-hidden token when fog is disabled", () => {
    const tokens = [token("hero", { ownerId: "p1" }), token("monster", { x: 250 })];
    const visible = playerVisibleTokenIds(scene({ fogEnabled: false }), tokens, lighting, "p1");
    expect(visible).toEqual(new Set(["hero", "monster"]));
  });

  it("uses revealed fog cells in manual fog and always keeps the owner's token", () => {
    const manualScene = scene({ losEnabled: false, revealed: ["0,0"] });
    const tokens = [
      token("hero", { ownerId: "p1" }),
      token("revealed", { x: 25, y: 25 }),
      token("fogged", { x: 250, y: 50 }),
      token("owned-fogged", { x: 250, y: 150, ownerId: "p1" }),
    ];
    expect(playerVisibleTokenIds(manualScene, tokens, lighting, "p1")).toEqual(
      new Set(["hero", "revealed", "owned-fogged"])
    );
    expect(playerVisibleTokenIds(manualScene, tokens, lighting, "p2")).toEqual(
      new Set(["revealed"])
    );
  });

  it("falls back to manual fog when the lighting layer is off", () => {
    const tokens = [token("hero", { ownerId: "p1" }), token("monster", { x: 250 })];
    const visible = playerVisibleTokenIds(
      scene({ revealed: [] }),
      tokens,
      { walls: true, lighting: false },
      "p1"
    );
    expect(visible).toEqual(new Set(["hero"]));
    expect(
      playerVisibleTokenIds(
        scene({ revealed: ["0,0"] }),
        tokens,
        { walls: true, lighting: false },
        "p1"
      ).has("monster")
    ).toBe(false);
  });

  it("blocks tokens behind walls and closed doors, but not open doors", () => {
    const tokens = [
      token("hero", { ownerId: "p1", characterId: "c1", visionRadius: 200 }),
      token("monster", { x: 250, y: 50 }),
    ];
    expect(
      playerVisibleTokenIds(scene({ walls: [wall()] }), tokens, lighting, "p1").has("monster")
    ).toBe(false);
    expect(
      playerVisibleTokenIds(
        scene({ walls: [wall({ kind: "door", open: true })] }),
        tokens,
        lighting,
        "p1"
      ).has("monster")
    ).toBe(true);
    expect(
      playerVisibleTokenIds(
        scene({ walls: [wall({ kind: "door", open: false })] }),
        tokens,
        lighting,
        "p1"
      ).has("monster")
    ).toBe(false);
  });

  it("ignores hidden walls and walls when the walls layer is off", () => {
    const tokens = [
      token("hero", { ownerId: "p1", characterId: "c1", visionRadius: 200 }),
      token("monster", { x: 250, y: 50 }),
    ];
    expect(
      playerVisibleTokenIds(scene({ walls: [wall({ hidden: true })] }), tokens, lighting, "p1").has(
        "monster"
      )
    ).toBe(true);
    expect(
      playerVisibleTokenIds(
        scene({ walls: [wall()] }),
        tokens,
        { walls: false, lighting: true },
        "p1"
      ).has("monster")
    ).toBe(true);
  });

  it("applies ambient light, token vision modes, and token lights", () => {
    const origin = token("hero", { ownerId: "p1", characterId: "c1", visionRadius: 200 });
    const monster = token("monster", { x: 250, y: 50 });
    // Darkness without a light leaves only the owner's token visible.
    expect(
      playerVisibleTokenIds(
        scene({ ambientLight: "darkness" }),
        [origin, monster],
        lighting,
        "p1"
      ).has("monster")
    ).toBe(false);
    // Darkvision sees the area dimly.
    expect(
      playerVisibleTokenIds(
        scene({ ambientLight: "darkness" }),
        [{ ...origin, visionMode: "darkvision" }, monster],
        lighting,
        "p1"
      ).has("monster")
    ).toBe(true);
    // Low-light vision does not turn darkness into visible.
    expect(
      playerVisibleTokenIds(
        scene({ ambientLight: "darkness" }),
        [{ ...origin, visionMode: "low-light" }, monster],
        lighting,
        "p1"
      ).has("monster")
    ).toBe(false);
    // A light carried by this token illuminates the monster at the far end.
    expect(
      playerVisibleTokenIds(
        scene({ ambientLight: "darkness" }),
        [{ ...origin, lightRadius: 200 }, monster],
        lighting,
        "p1"
      ).has("monster")
    ).toBe(true);
    // An imported scene light illuminates the area even without a carried torch.
    expect(
      playerVisibleTokenIds(
        scene({
          ambientLight: "darkness",
          lights: [
            {
              id: "uvtt_light_1",
              x: 250,
              y: 50,
              brightRadius: 20,
              dimRadius: 50,
              color: "#ffd27d",
              intensity: 1,
              shadows: true,
            },
          ],
        }),
        [origin, monster],
        lighting,
        "p1"
      ).has("monster")
    ).toBe(true);
  });

  it("honors per-player vision scope and owner-private tokens", () => {
    const visionScene = scene({ visionScope: "per-player" });
    const tokens = [
      token("p1-token", { ownerId: "p1", characterId: "c1", x: 50, y: 50, visionRadius: 20 }),
      token("p2-token", { ownerId: "p2", characterId: "c2", x: 150, y: 50, visionRadius: 20 }),
      token("monster", { x: 220, y: 50 }),
    ];
    expect(playerVisibleTokenIds(visionScene, tokens, lighting, "p1").has("monster")).toBe(false);
    expect(playerVisibleTokenIds(visionScene, tokens, lighting, "p2").has("monster")).toBe(true);

    // Shared party vision lets any linked character token grant sight to the party.
    expect(
      playerVisibleTokenIds(scene({ visionScope: "shared" }), tokens, lighting, "p1").has("monster")
    ).toBe(true);
    // An unlinked token still grants sight to its own owner only.
    const unlinked = [
      token("p1-token", { ownerId: "p1", characterId: "c1", x: 50, y: 50, visionRadius: 20 }),
      token("p2-token", { ownerId: "p2", characterId: null, x: 150, y: 50, visionRadius: 20 }),
      token("monster", { x: 220, y: 50 }),
    ];
    expect(
      playerVisibleTokenIds(scene({ visionScope: "shared" }), unlinked, lighting, "p1").has(
        "monster"
      )
    ).toBe(false);
    expect(
      playerVisibleTokenIds(scene({ visionScope: "shared" }), unlinked, lighting, "p2").has(
        "monster"
      )
    ).toBe(true);
  });

  it("never exposes hidden tokens or tokens on hidden scenes", () => {
    const tokens = [token("hidden", { hidden: true, ownerId: "p1" }), token("visible")];
    expect(playerVisibleTokenIds(scene({ fogEnabled: false }), tokens, lighting, "p1")).toEqual(
      new Set(["visible"])
    );
    expect(playerVisibleTokenIds(scene({ visible: false }), tokens, lighting, "p1").size).toBe(0);
  });

  it("uses party vision for GM player-preview summaries even in per-player scope", () => {
    const visionScene = scene({ visionScope: "per-player" });
    const tokens = [
      token("p1-token", { ownerId: "p1", characterId: "c1", x: 50, y: 50, visionRadius: 20 }),
      token("p2-token", { ownerId: "p2", characterId: "c2", x: 150, y: 50, visionRadius: 20 }),
      token("monster", { x: 220, y: 50 }),
    ];
    expect(playerVisibleTokenIds(visionScene, tokens, lighting, "p1").has("monster")).toBe(false);
    expect(
      playerVisibleTokenIds(visionScene, tokens, lighting, "gm", { preview: true }).has("monster")
    ).toBe(true);
  });
});
