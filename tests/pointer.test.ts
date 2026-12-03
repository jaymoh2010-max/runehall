import { describe, expect, it } from "vitest";
import { pointerLabel } from "../src/shared/pointer";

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
