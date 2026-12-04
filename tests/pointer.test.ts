import { describe, expect, it } from "vitest";
import {
  pointerColor,
  pointerDotSize,
  pointerLabel,
  pointerLabelSize,
} from "../src/shared/pointer";

describe("pointer labels", () => {
  it("uses GM for the campaign GM", () => {
    expect(pointerLabel("Test GM", true)).toBe("GM");
  });

  it("uses the player's first name", () => {
    expect(pointerLabel("Ada Lovelace", false)).toBe("Ada");
    expect(pointerLabel("  Nym   Quickstep ", false)).toBe("Nym");
  });

  it("falls back when a display name is blank", () => {
    expect(pointerLabel("   ", false)).toBe("Player");
  });
});

describe("pointer colours", () => {
  it("assigns the same colour to the same user on every client", () => {
    expect(pointerColor("user-ada")).toBe(pointerColor("user-ada"));
    expect(pointerColor("user-ada")).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("uses Owlbear-style grid-relative dot sizes", () => {
    expect(pointerDotSize(64)).toBe(15);
    expect(pointerDotSize(20)).toBe(12);
    expect(pointerDotSize(200)).toBe(26);
    expect(pointerLabelSize(pointerDotSize(64))).toBeGreaterThanOrEqual(10);
  });
});
