/** Label shown beside a held pointer on the table map. */
export function pointerLabel(displayName: string, isGm: boolean): string {
  if (isGm) return "GM";
  const first = displayName.trim().split(/\s+/)[0];
  return first || "Player";
}

/**
 * Owlbear-style player colours. The stable hash means every client agrees on
 * the colour for a user without storing an extra preference.
 */
const POINTER_COLORS = [
  "#f2555a",
  "#8b6cf6",
  "#35b9a6",
  "#e9b23c",
  "#4f9cf5",
  "#67c96b",
  "#ef79b3",
  "#f08a3c",
] as const;

/** Stable pointer colour for a user, shared by their marker and name tag. */
export function pointerColor(userId: string): string {
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index++) {
    hash ^= userId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return POINTER_COLORS[(hash >>> 0) % POINTER_COLORS.length];
}

/** Pointer dot diameter in scene pixels, matching Owlbear's grid-relative size. */
export function pointerDotSize(gridSize: number): number {
  return Math.round(Math.max(12, Math.min(26, gridSize * 0.24)));
}

/** Name tag text size that keeps the label legible at every dot size. */
export function pointerLabelSize(dotSize: number): number {
  return Math.round(Math.max(10, Math.min(13, dotSize * 0.62)));
}
