import { describe, expect, it } from "vitest";
import {
  centerPortraitCrop,
  clampPortraitCrop,
  defaultPortraitCrop,
  fitWholePortraitCrop,
  movePortraitCrop,
  portraitCropLimits,
  portraitView,
  resizePortraitCrop,
  resizePortraitCropFromCorner,
} from "../src/client/portraitCrop";

describe("portrait crop geometry", () => {
  it("starts with the largest centred square", () => {
    expect(defaultPortraitCrop(500, 500)).toEqual({ x: 0, y: 0, size: 500 });
    expect(defaultPortraitCrop(200, 100)).toEqual({ x: 50, y: 0, size: 100 });
  });

  it("biases tall images toward the top where faces usually are", () => {
    expect(defaultPortraitCrop(100, 300)).toEqual({ x: 0, y: 40, size: 100 });
  });

  it("lets a small crop sit anywhere inside the image, including corners", () => {
    const corner = clampPortraitCrop(400, 300, { x: 999, y: 999, size: 60 });
    expect(corner).toEqual({ x: 340, y: 240, size: 60 });
    expect(clampPortraitCrop(400, 300, { x: -50, y: -50, size: 60 })).toEqual({
      x: 0,
      y: 0,
      size: 60,
    });
  });

  it("allows zooming out past the edges so the whole picture fits", () => {
    expect(fitWholePortraitCrop(200, 100)).toEqual({ x: 0, y: -50, size: 200 });
    // An oversized crop must still contain the image on the short axis.
    expect(clampPortraitCrop(200, 100, { x: 0, y: 20, size: 200 })).toEqual({
      x: 0,
      y: 0,
      size: 200,
    });
    expect(clampPortraitCrop(200, 100, { x: 0, y: -999, size: 200 })).toEqual({
      x: 0,
      y: -100,
      size: 200,
    });
  });

  it("clamps size to the image limits", () => {
    const limits = portraitCropLimits(1000, 500);
    expect(limits).toEqual({ min: 40, max: 1000 });
    expect(clampPortraitCrop(1000, 500, { x: 0, y: 0, size: 5 }).size).toBe(40);
    expect(clampPortraitCrop(1000, 500, { x: 0, y: 0, size: 5000 }).size).toBe(1000);
  });

  it("covers every allowed crop with the editor view", () => {
    expect(portraitView(200, 100)).toEqual({ x: 0, y: -100, width: 200, height: 300 });
    expect(portraitView(100, 100)).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it("moves and recentres within bounds", () => {
    const crop = { x: 10, y: 10, size: 50 };
    expect(movePortraitCrop(200, 100, crop, 500, 5)).toEqual({ x: 150, y: 15, size: 50 });
    expect(centerPortraitCrop(200, 100, crop, 0, 0)).toEqual({ x: 0, y: 0, size: 50 });
  });

  it("resizes around the centre", () => {
    expect(resizePortraitCrop(200, 200, { x: 50, y: 50, size: 100 }, 50)).toEqual({
      x: 75,
      y: 75,
      size: 50,
    });
  });

  it("resizes from a corner while keeping the opposite corner fixed", () => {
    const start = { x: 50, y: 50, size: 50 };
    expect(resizePortraitCropFromCorner(200, 200, start, "se", { x: 130, y: 120 })).toEqual({
      x: 50,
      y: 50,
      size: 80,
    });
    expect(resizePortraitCropFromCorner(200, 200, start, "nw", { x: 20, y: 40 })).toEqual({
      x: 20,
      y: 20,
      size: 80,
    });
    // Growing past the bottom edge stops at the edge instead of sliding the anchor.
    expect(resizePortraitCropFromCorner(200, 200, start, "se", { x: 400, y: 400 })).toEqual({
      x: 50,
      y: 50,
      size: 150,
    });
  });

  it("can grow a corner drag beyond a narrow image when the anchor is on the edge", () => {
    const start = { x: 0, y: 0, size: 100 };
    expect(resizePortraitCropFromCorner(100, 300, start, "se", { x: 400, y: 260 })).toEqual({
      x: 0,
      y: 0,
      size: 300,
    });
  });
});
