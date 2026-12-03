import { describe, expect, it } from "vitest";
import {
  clampFogBrushSize,
  FOG_BRUSH_SIZES,
  fogBrushCells,
  fogBrushLabel,
  fogRectCells,
} from "../src/client/components/table/fogBrush";

describe("fog brush cells", () => {
  it("fills a square for the grid brush", () => {
    expect(fogBrushCells(4, 4, 1, "grid", 10, 10)).toHaveLength(1);
    expect(fogBrushCells(4, 4, 3, "grid", 10, 10)).toHaveLength(9);
    expect(fogBrushCells(4, 4, 5, "grid", 10, 10)).toHaveLength(25);
    expect(fogBrushCells(4, 4, 3, "grid", 10, 10)).toContain("3,3");
    expect(fogBrushCells(4, 4, 3, "grid", 10, 10)).toContain("5,5");
  });

  it("rounds the corners off the circle brush", () => {
    expect(fogBrushCells(4, 4, 3, "circle", 10, 10)).toHaveLength(9);
    expect(fogBrushCells(4, 4, 5, "circle", 10, 10)).toHaveLength(21);
    expect(fogBrushCells(4, 4, 7, "circle", 10, 10)).toHaveLength(37);
    expect(fogBrushCells(4, 4, 9, "circle", 10, 10)).toHaveLength(69);
    expect(fogBrushCells(4, 4, 5, "circle", 10, 10)).not.toContain("2,2");
    expect(fogBrushCells(4, 4, 5, "circle", 10, 10)).toContain("2,4");
  });

  it("clips the brush at scene edges", () => {
    expect(fogBrushCells(0, 0, 3, "grid", 10, 10).sort()).toEqual(
      ["0,0", "0,1", "1,0", "1,1"].sort()
    );
    expect(fogBrushCells(9, 9, 3, "circle", 10, 10)).toHaveLength(4);
    expect(fogBrushCells(0, 0, 5, "circle", 10, 10)).not.toContain("-1,0");
  });

  it("covers a drag rectangle in either direction", () => {
    expect(fogRectCells(2, 2, 4, 4, 10, 10)).toHaveLength(9);
    expect(fogRectCells(4, 4, 2, 2, 10, 10)).toEqual(fogRectCells(2, 2, 4, 4, 10, 10));
    expect(fogRectCells(2, 2, 2, 2, 10, 10)).toEqual(["2,2"]);
  });

  it("clips drag rectangles at scene edges", () => {
    expect(fogRectCells(-3, -3, 1, 1, 10, 10)).toHaveLength(4);
    expect(fogRectCells(8, 8, 20, 20, 10, 10)).toHaveLength(4);
  });

  it("keeps the selected size valid for each shape", () => {
    expect(FOG_BRUSH_SIZES.grid).toEqual([1, 3, 5]);
    expect(FOG_BRUSH_SIZES.circle).toEqual([3, 5, 7, 9]);
    expect(clampFogBrushSize("grid", 3)).toBe(3);
    expect(clampFogBrushSize("grid", 9)).toBe(5);
    expect(clampFogBrushSize("circle", 1)).toBe(3);
    expect(clampFogBrushSize("circle", 5)).toBe(5);
  });

  it("labels grid cells and circle diameters", () => {
    expect(fogBrushLabel("grid", 3)).toBe("3×3");
    expect(fogBrushLabel("circle", 3)).toBe("15 ft");
    expect(fogBrushLabel("circle", 9)).toBe("45 ft");
  });
});
