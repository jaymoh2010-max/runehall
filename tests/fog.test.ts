import { describe, expect, it } from "vitest";
import { fogGridDimensions, sceneFogCells } from "../src/shared/fog";

describe("fog scene cells", () => {
  it("covers the full grid", () => {
    expect(fogGridDimensions(1600, 1000, 70)).toEqual({ cols: 23, rows: 15 });
    const cells = sceneFogCells(1600, 1000, 70);
    expect(cells).toHaveLength(23 * 15);
    expect(cells[0]).toBe("0,0");
    expect(cells).toContain("22,14");
  });

  it("rounds partial cells up and clamps tiny grid values", () => {
    expect(fogGridDimensions(101, 100, 20)).toEqual({ cols: 6, rows: 5 });
    expect(fogGridDimensions(0, 0, 0)).toEqual({ cols: 1, rows: 1 });
  });

  it("returns unique cells", () => {
    const cells = sceneFogCells(500, 400, 50);
    expect(new Set(cells).size).toBe(cells.length);
  });
});
