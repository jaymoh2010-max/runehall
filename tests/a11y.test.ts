import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAP_TILE_SIZE,
  mapTilesFor,
  visibleMapTiles,
  visibleSceneRect,
} from "../src/shared/mapTiles";
import { buildMapSummary, describeMapToken } from "../src/shared/mapSummary";
import type { InitiativeEntry, Token } from "../src/shared/types";

function token(overrides: Partial<Token> = {}): Token {
  return {
    id: "tok_1",
    sceneId: "scene_1",
    name: "Hero",
    imageUrl: null,
    characterId: "char_1",
    monsterId: null,
    companionId: null,
    ownerId: "user_1",
    x: 100,
    y: 100,
    size: 1,
    visionRadius: 60,
    lightRadius: 0,
    lightColor: "#ffd27d",
    visionMode: "normal",
    color: "#c8a96b",
    hpCurrent: 12,
    hpMax: 20,
    ac: 18,
    conditions: [],
    turnEffects: {
      fastHealing: 0,
      fastHealingActive: false,
      fastHealingNote: "",
      regeneration: 0,
      regenerationActive: false,
      regenerationNote: "",
      regenerationDeactivatedBy: [],
      persistentDamage: [],
    },
    hidden: false,
    locked: false,
    sortOrder: 0,
    ...overrides,
  };
}

describe("map tiling", () => {
  it("splits a scene into clipped edge tiles", () => {
    const tiles = mapTilesFor(2300, 1500, MAP_TILE_SIZE);
    expect(tiles).toHaveLength(3 * 2);
    expect(tiles.find((tile) => tile.column === 2 && tile.row === 0)).toMatchObject({
      x: 2048,
      y: 0,
      width: 252,
      height: 1024,
    });
    expect(tiles.find((tile) => tile.column === 2 && tile.row === 1)?.height).toBe(476);
  });

  it("mounts only tiles intersecting the visible scene viewport with overscan", () => {
    const tiles = mapTilesFor(6000, 4000);
    expect(tiles).toHaveLength(6 * 4);
    const view = visibleSceneRect(0, 0, 0.5, 1200, 800, 0);
    expect(view).toEqual({ left: 0, top: 0, width: 2400, height: 1600 });
    const visible = visibleMapTiles(tiles, view);
    expect(visible.length).toBeLessThan(tiles.length);
    expect(visible.every((tile) => tile.x < 2400 && tile.y < 1600)).toBe(true);
    const overscan = visibleSceneRect(0, 0, 0.5, 1200, 800, 160);
    expect(overscan.width).toBe(3040);
    expect(visibleMapTiles(tiles, overscan).length).toBeGreaterThanOrEqual(visible.length);
  });

  it("returns no tiles for an empty scene and all tiles for an unknown viewport", () => {
    expect(mapTilesFor(0, 100)).toEqual([]);
    const tiles = mapTilesFor(1200, 900);
    expect(visibleMapTiles(tiles, { left: 0, top: 0, width: 0, height: 0 })).toHaveLength(2);
  });
});

describe("screen-reader map summary", () => {
  it("describes scene, tokens, selection, and initiative state", () => {
    const hero = token({ id: "tok_hero", name: "Hero", x: 170, y: 240 });
    const goblin = token({
      id: "tok_goblin",
      name: "Goblin",
      characterId: null,
      monsterId: "mon:goblin",
      hpCurrent: 6,
      hpMax: 6,
      ac: 16,
      conditions: [{ name: "Frightened", value: 1, duration: 2 }],
    });
    const entries: InitiativeEntry[] = [
      {
        id: "i1",
        tokenId: null,
        name: "Goblin",
        initiative: 18,
        color: "#fff",
        ownerId: null,
        sceneId: "scene_1",
      },
      {
        id: "i2",
        tokenId: "tok_hero",
        name: "Hero",
        initiative: 12,
        color: "#fff",
        ownerId: "user_1",
        sceneId: "scene_1",
        pending: true,
      },
    ];
    const summary = buildMapSummary({
      sceneName: "Sunken Vault",
      width: 1600,
      height: 1000,
      gridSize: 70,
      tokens: [hero, goblin],
      selectedTokenId: "tok_hero",
      initiative: entries,
      round: 2,
      turnIndex: 1,
    });
    expect(summary.title).toBe("Current map: Sunken Vault");
    expect(summary.overview).toContain("2 tokens");
    expect(summary.selection).toContain("Selected: Hero");
    expect(summary.selection).toContain("12 of 20 hit points");
    expect(summary.selection).toContain("at 170 by 240");
    expect(summary.turn).toBe("Round 2. Turn 2 of 2: Hero. Waiting for initiative.");
    expect(summary.tokens[1]).toContain("conditions: Frightened 1 (2 rounds)");
    expect(summary.live).toContain("Selected Hero");
  });

  it("keeps hidden tokens and hidden picks out of player-facing summaries", () => {
    const hidden = token({ id: "hidden", name: "Secret", hidden: true });
    const visible = token({ id: "visible", name: "Visible" });
    const player = buildMapSummary({
      sceneName: "Hall",
      width: 800,
      height: 600,
      gridSize: 50,
      tokens: [hidden, visible],
      selectedTokenId: "hidden",
    });
    expect(player.tokens).toHaveLength(1);
    expect(player.tokens[0]).toContain("Visible");
    expect(player.selection).toBe("The selected token is not visible on this map.");
    expect(player.live).toContain("Selection hidden");
    expect(describeMapToken(hidden, { isGm: true })).toContain("hidden");
    const gm = buildMapSummary({
      sceneName: "Hall",
      width: 800,
      height: 600,
      gridSize: 50,
      tokens: [hidden, visible],
      isGm: true,
      selectedTokenId: "hidden",
    });
    expect(gm.tokens).toHaveLength(2);
    expect(gm.selection).toContain("hidden");
  });
});

describe("display preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  function setup(storedValue?: string) {
    const store = new Map<string, string>();
    if (storedValue !== undefined) store.set("runehall:display:v1", storedValue);
    const storageListeners: ((event: { key: string | null }) => void)[] = [];
    const root = { dataset: {} as Record<string, string | undefined> };
    const fakeWindow = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
      addEventListener: (type: string, listener: (event: { key: string | null }) => void) => {
        if (type === "storage") storageListeners.push(listener);
      },
      matchMedia: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    };
    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("document", { documentElement: root });
    return { store, root, storageListeners };
  }

  it("loads, applies, and persists contrast choices", async () => {
    const { store, root } = setup(JSON.stringify({ contrast: "high" }));
    const preferences = await import("../src/client/displayPreferences");
    expect(preferences.getDisplayPreferences()).toEqual({ contrast: "high", dice: "full" });
    preferences.applyDisplayPreferences();
    expect(root.dataset.contrast).toBe("high");

    preferences.setContrastSetting("normal");
    expect(root.dataset.contrast).toBe("normal");
    expect(JSON.parse(store.get("runehall:display:v1") ?? "{}").contrast).toBe("normal");

    preferences.setContrastSetting("auto");
    expect(root.dataset.contrast).toBeUndefined();
    expect(JSON.parse(store.get("runehall:display:v1") ?? "{}").contrast).toBe("auto");
  });

  it("falls back to auto, syncs storage events, and unsubscribes listeners", async () => {
    const { store, root, storageListeners } = setup("{not-json");
    const preferences = await import("../src/client/displayPreferences");
    expect(preferences.getDisplayPreferences().contrast).toBe("auto");
    expect(root.dataset.contrast).toBeUndefined();

    const seen: string[] = [];
    const unsubscribe = preferences.subscribeDisplayPreferences(() => {
      seen.push(preferences.getDisplayPreferences().contrast);
    });
    store.set("runehall:display:v1", JSON.stringify({ contrast: "high" }));
    for (const listener of storageListeners) listener({ key: "runehall:display:v1" });
    expect(root.dataset.contrast).toBe("high");
    expect(seen).toEqual(["high"]);

    unsubscribe();
    preferences.setContrastSetting("normal");
    expect(root.dataset.contrast).toBe("normal");
    expect(seen).toEqual(["high"]);
  });

  it("prefers explicit contrast and respects the operating system in auto", async () => {
    setup();
    const preferences = await import("../src/client/displayPreferences");
    expect(preferences.effectiveHighContrast("high", false)).toBe(true);
    expect(preferences.effectiveHighContrast("normal", true)).toBe(false);
    expect(preferences.effectiveHighContrast("auto", true)).toBe(true);
    expect(preferences.effectiveHighContrast("auto", false)).toBe(false);
    expect(preferences.systemPrefersHighContrast()).toBe(false);
  });

  it("stores the dice tray setting beside contrast and gates reveals", async () => {
    const { store } = setup(JSON.stringify({ contrast: "high", dice: "bogus" }));
    const preferences = await import("../src/client/displayPreferences");
    expect(preferences.getDisplayPreferences().dice).toBe("full");

    preferences.setDiceAnimationSetting("mine");
    const saved = JSON.parse(store.get("runehall:display:v1") ?? "{}");
    expect(saved).toEqual({ contrast: "high", dice: "mine" });

    preferences.setContrastSetting("normal");
    expect(preferences.getDisplayPreferences()).toEqual({ contrast: "normal", dice: "mine" });

    expect(preferences.shouldRevealRoll("full", false)).toBe(true);
    expect(preferences.shouldRevealRoll("short", false)).toBe(true);
    expect(preferences.shouldRevealRoll("mine", false)).toBe(false);
    expect(preferences.shouldRevealRoll("mine", true)).toBe(true);
    expect(preferences.shouldRevealRoll("off", true)).toBe(false);
  });
});
