/**
 * Geometry for the portrait cropper.
 *
 * A crop is a square in source-image pixels. On each axis the square either sits fully inside
 * the image (when it is no wider than the image on that axis) or fully contains the image (when
 * it is wider), which lets a player zoom out past the image edges to keep a tall or wide picture
 * whole. Any area outside the image is filled with the backdrop colour on export.
 */
export interface PortraitCrop {
  x: number;
  y: number;
  size: number;
}

export interface PortraitView {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PortraitCorner = "nw" | "ne" | "sw" | "se";

export const PORTRAIT_BACKDROP = "#0b1017";
const EPSILON = 1e-6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Smallest and largest crop squares allowed for an image. */
export function portraitCropLimits(width: number, height: number): { min: number; max: number } {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  return { min: Math.min(short, Math.max(16, long * 0.04)), max: long };
}

function clampAxis(position: number, size: number, extent: number): number {
  return size <= extent ? clamp(position, 0, extent - size) : clamp(position, extent - size, 0);
}

/** Pull any crop back into the allowed range, keeping its position as close as possible. */
export function clampPortraitCrop(width: number, height: number, crop: PortraitCrop): PortraitCrop {
  const limits = portraitCropLimits(width, height);
  const size = clamp(crop.size, limits.min, limits.max);
  return {
    x: clampAxis(crop.x, size, width),
    y: clampAxis(crop.y, size, height),
    size,
  };
}

/** The starting crop: the largest square inside the image, biased toward the top of tall art. */
export function defaultPortraitCrop(width: number, height: number): PortraitCrop {
  const size = Math.min(width, height);
  return clampPortraitCrop(width, height, {
    x: (width - size) / 2,
    y: height > width ? (height - size) * 0.2 : (height - size) / 2,
    size,
  });
}

/** A crop that keeps the whole image visible, padded to a square. */
export function fitWholePortraitCrop(width: number, height: number): PortraitCrop {
  const size = Math.max(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}

/** The region of image space the editor shows: the image plus room for an oversized crop. */
export function portraitView(width: number, height: number): PortraitView {
  const { max } = portraitCropLimits(width, height);
  const x = Math.min(0, width - max);
  const y = Math.min(0, height - max);
  return {
    x,
    y,
    width: Math.max(width, max) - x,
    height: Math.max(height, max) - y,
  };
}

export function movePortraitCrop(
  width: number,
  height: number,
  crop: PortraitCrop,
  dx: number,
  dy: number
): PortraitCrop {
  return clampPortraitCrop(width, height, { ...crop, x: crop.x + dx, y: crop.y + dy });
}

/** Resize around the crop's centre (used by the wheel, slider and keyboard). */
export function resizePortraitCrop(
  width: number,
  height: number,
  crop: PortraitCrop,
  size: number
): PortraitCrop {
  const limits = portraitCropLimits(width, height);
  const next = clamp(size, limits.min, limits.max);
  const cx = crop.x + crop.size / 2;
  const cy = crop.y + crop.size / 2;
  return clampPortraitCrop(width, height, { x: cx - next / 2, y: cy - next / 2, size: next });
}

/** Centre the crop on a point, keeping its size. */
export function centerPortraitCrop(
  width: number,
  height: number,
  crop: PortraitCrop,
  cx: number,
  cy: number
): PortraitCrop {
  return clampPortraitCrop(width, height, {
    ...crop,
    x: cx - crop.size / 2,
    y: cy - crop.size / 2,
  });
}

/**
 * Valid sizes for a square edge anchored at `anchor` and growing in `direction` along an axis of
 * length `extent`.
 */
function anchoredRange(anchor: number, direction: 1 | -1, extent: number): [number, number] {
  // Mirror the negative direction so both cases share one rule.
  const a = direction === 1 ? anchor : extent - anchor;
  if (a > EPSILON) return [0, Math.max(0, extent - a)];
  if (a < -EPSILON) return [extent - a, Number.POSITIVE_INFINITY];
  return [0, Number.POSITIVE_INFINITY];
}

const CORNER_DIRECTIONS: Record<PortraitCorner, { dx: 1 | -1; dy: 1 | -1 }> = {
  nw: { dx: -1, dy: -1 },
  ne: { dx: 1, dy: -1 },
  sw: { dx: -1, dy: 1 },
  se: { dx: 1, dy: 1 },
};

/**
 * Resize by dragging a corner to `point` (image pixels) while the opposite corner of `start`
 * stays fixed.
 */
export function resizePortraitCropFromCorner(
  width: number,
  height: number,
  start: PortraitCrop,
  corner: PortraitCorner,
  point: { x: number; y: number }
): PortraitCrop {
  const { dx, dy } = CORNER_DIRECTIONS[corner];
  const anchorX = dx === 1 ? start.x : start.x + start.size;
  const anchorY = dy === 1 ? start.y : start.y + start.size;
  const desired = Math.max(dx * (point.x - anchorX), dy * (point.y - anchorY));
  const limits = portraitCropLimits(width, height);
  const [loX, hiX] = anchoredRange(anchorX, dx, width);
  const [loY, hiY] = anchoredRange(anchorY, dy, height);
  const lo = Math.max(limits.min, loX, loY);
  const hi = Math.min(limits.max, hiX, hiY);
  if (lo > hi + EPSILON) {
    return resizePortraitCrop(width, height, start, desired);
  }
  const size = clamp(desired, lo, Math.max(lo, hi));
  return clampPortraitCrop(width, height, {
    x: dx === 1 ? anchorX : anchorX - size,
    y: dy === 1 ? anchorY : anchorY - size,
    size,
  });
}

/** Draw the cropped square into a canvas context of `outputSize` pixels. */
export function drawPortraitCrop(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource & { naturalWidth: number; naturalHeight: number },
  crop: PortraitCrop,
  outputSize: number
): void {
  const scale = outputSize / crop.size;
  context.clearRect(0, 0, outputSize, outputSize);
  context.fillStyle = PORTRAIT_BACKDROP;
  context.fillRect(0, 0, outputSize, outputSize);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    -crop.x * scale,
    -crop.y * scale,
    image.naturalWidth * scale,
    image.naturalHeight * scale
  );
}
