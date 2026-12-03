/** Label shown beside a held pointer on the table map. */
export function pointerLabel(displayName: string, isGm: boolean): string {
  if (isGm) return "GM";
  const first = displayName.trim().split(/\s+/)[0];
  return first || "Player";
}
