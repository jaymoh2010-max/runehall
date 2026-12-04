/**
 * Static colors for table pointers. The GM always uses the reserved red so
 * their pointer is instantly recognizable; players draw from the remaining
 * palette and keep the color stored on their campaign membership.
 */
export const GM_POINTER_COLOR = "#f2555a";

export const PLAYER_POINTER_COLORS = [
  "#8b6cf6",
  "#35b9a6",
  "#e9b23c",
  "#4f9cf5",
  "#67c96b",
  "#ef79b3",
  "#f08a3c",
  "#59c3e6",
  "#c084fc",
  "#a3d65c",
  "#ff8f70",
  "#f4c95d",
] as const;

/** The GM is always labelled GM; players use their first two initials. */
export function pointerInitials(displayName: string, isGm: boolean): string {
  if (isGm) return "GM";
  return (
    displayName
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

/** Pick a campaign color that no other member is using yet. */
export function nextPointerColor(usedColors: Iterable<string>): string {
  const used = new Set([...usedColors].map((color) => color.trim().toLowerCase()).filter(Boolean));
  for (const color of PLAYER_POINTER_COLORS) {
    if (!used.has(color.toLowerCase())) return color;
  }
  // Larger tables eventually exhaust the curated palette; derive additional
  // distinct hues instead of reusing a color already in play.
  for (let index = 0; index < 360; index++) {
    const color = `hsl(${Math.round((index * 137.508) % 360)} 72% ${index % 2 === 0 ? 58 : 48}%)`;
    if (!used.has(color)) return color;
  }
  return PLAYER_POINTER_COLORS[0];
}

/** GM color is role-based; players keep their stored campaign color. */
export function effectivePointerColor(role: "gm" | "player", memberColor: string): string {
  if (role === "gm") return GM_POINTER_COLOR;
  return memberColor || PLAYER_POINTER_COLORS[0];
}

/** Pointer dot diameter in scene pixels, matching Owlbear's grid-relative size. */
export function pointerDotSize(gridSize: number): number {
  return Math.round(Math.max(12, Math.min(26, gridSize * 0.24)));
}

/** Name tag text size that keeps the label legible at every dot size. */
export function pointerLabelSize(dotSize: number): number {
  return Math.round(Math.max(10, Math.min(13, dotSize * 0.62)));
}
