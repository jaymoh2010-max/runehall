import { describe, expect, it } from "vitest";
import { mountBlockReason, tokenAtPoint, type MountToken } from "../src/shared/mounting";
import type { Token } from "../src/shared/types";

const mountToken = (overrides: Partial<MountToken> = {}): MountToken => ({
  id: "tok_rider",
  name: "Rider",
  sceneId: "scene_1",
  size: 1,
  ownerId: "usr_player",
  mountedOnId: null,
  ...overrides,
});

const token = (overrides: Partial<Token> = {}): Token =>
  ({
    id: "tok_1",
    sceneId: "scene_1",
    name: "Token",
    imageUrl: null,
    characterId: null,
    ownerId: null,
    x: 35,
    y: 35,
    size: 1,
    visionRadius: 60,
    lightRadius: 0,
    lightColor: "#ffffff",
    visionMode: "normal",
    color: "#c8a96b",
    hpCurrent: 10,
    hpMax: 10,
    ac: 15,
    conditions: [],
    hidden: false,
    locked: false,
    sortOrder: 0,
    ...overrides,
  }) as Token;

describe("token mounting", () => {
  it("allows a rider on a mount at least one size larger", () => {
    const rider = mountToken();
    const large = mountToken({ id: "tok_mount", name: "Large", size: 2, ownerId: "usr_other" });
    expect(mountBlockReason(rider, large, [rider, large])).toBeNull();
  });

  it("rejects a mount that is the same size or only one cell larger is not enough", () => {
    const rider = mountToken({ size: 2, name: "Huge rider" });
    const huge = mountToken({ id: "tok_mount", name: "Huge", size: 3, ownerId: "usr_other" });
    expect(mountBlockReason(rider, huge, [rider, huge])).toBeNull();

    const largeRider = mountToken({ size: 2, name: "Large rider" });
    const largeMount = mountToken({ id: "tok_same", name: "Large mount", size: 2 });
    expect(mountBlockReason(largeRider, largeMount, [largeRider, largeMount])).toMatch(
      /at least one size larger/
    );
  });

  it("only lets player tokens act as mounts", () => {
    const rider = mountToken();
    const monster = mountToken({ id: "tok_monster", name: "Dragon", size: 4, ownerId: null });
    expect(mountBlockReason(rider, monster, [rider, monster])).toMatch(/player token/);
  });

  it("prevents mounted tokens from joining another mount pair", () => {
    const rider = mountToken();
    const mount = mountToken({ id: "tok_mount", name: "Horse", size: 2, ownerId: "usr_other" });
    const otherRider = mountToken({ id: "tok_other", name: "Other", mountedOnId: "tok_mount" });
    expect(mountBlockReason(rider, mount, [rider, mount, otherRider])).toMatch(
      /already carries a rider/
    );
  });

  it("finds the topmost token under a point and skips mounted riders", () => {
    const mount = token({ id: "tok_mount", name: "Horse", x: 100, y: 100, size: 2 });
    const rider = token({
      id: "tok_rider",
      name: "Rider",
      x: 100,
      y: 100,
      mountedOnId: "tok_mount",
    });
    expect(tokenAtPoint([mount, rider], 100, 100, 70)?.id).toBe("tok_mount");
    expect(tokenAtPoint([mount, rider], 240, 100, 70)).toBeNull();
  });
});
