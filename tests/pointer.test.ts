import { describe, expect, it } from "vitest";
import {
  GM_POINTER_COLOR,
  PLAYER_POINTER_COLORS,
  effectivePointerColor,
  nextPointerColor,
  pointerDotSize,
  pointerInitials,
  pointerLabelSize,
} from "../src/shared/pointer";

describe("pointer initials", () => {
  it("always labels the GM as GM", () => {
    expect(pointerInitials("Test GM", true)).toBe("GM");
  });

  it("uses the player's first two initials", () => {
    expect(pointerInitials("Ada Lovelace", false)).toBe("AL");
    expect(pointerInitials("  Nym   Quickstep ", false)).toBe("NQ");
  });

  it("handles a single name and a blank display name", () => {
    expect(pointerInitials("Morrow", false)).toBe("M");
    expect(pointerInitials("   ", false)).toBe("?");
  });
});

describe("pointer colours", () => {
  it("keeps the GM on the reserved static colour", () => {
    expect(effectivePointerColor("gm", PLAYER_POINTER_COLORS[0])).toBe(GM_POINTER_COLOR);
    expect(PLAYER_POINTER_COLORS).not.toContain(GM_POINTER_COLOR);
  });

  it("gives each player an unused campaign colour", () => {
    expect(nextPointerColor([])).toBe(PLAYER_POINTER_COLORS[0]);
    expect(nextPointerColor([PLAYER_POINTER_COLORS[0]])).toBe(PLAYER_POINTER_COLORS[1]);
    expect(
      nextPointerColor([
        PLAYER_POINTER_COLORS[0],
        PLAYER_POINTER_COLORS[1],
        PLAYER_POINTER_COLORS[2],
      ])
    ).toBe(PLAYER_POINTER_COLORS[3]);
  });

  it("keeps players on their stored colour", () => {
    expect(effectivePointerColor("player", "#123456")).toBe("#123456");
  });

  it("generates additional colours after the palette is exhausted", () => {
    const extra = nextPointerColor(PLAYER_POINTER_COLORS);
    expect(extra.startsWith("hsl(")).toBe(true);
    expect(PLAYER_POINTER_COLORS).not.toContain(extra);
  });
});

describe("pointer sizing", () => {
  it("uses Owlbear-style grid-relative dot sizes", () => {
    expect(pointerDotSize(64)).toBe(15);
    expect(pointerDotSize(20)).toBe(12);
    expect(pointerDotSize(200)).toBe(26);
    expect(pointerLabelSize(pointerDotSize(64))).toBeGreaterThanOrEqual(10);
  });
});
