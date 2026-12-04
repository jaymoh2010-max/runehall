/**
 * Accept the shapes players paste from Pathbuilder 2e and compatible sites:
 * the normal `{ success, build }` export, a double-encoded JSON string, a
 * nested `build` string, or the raw build object itself.
 */
export function extractPathbuilderBuild(input: unknown): Record<string, unknown> | null {
  let value = input;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof value !== "string") break;
    const text = value.trim();
    if (!text) return null;
    try {
      value = JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as Record<string, unknown>;
  if (payload.build !== undefined) {
    if (payload.build && typeof payload.build === "object" && !Array.isArray(payload.build)) {
      return payload.build as Record<string, unknown>;
    }
    if (typeof payload.build === "string") return extractPathbuilderBuild(payload.build);
    return null;
  }
  // Some sites paste only the build object without Pathbuilder's success wrapper.
  if (
    typeof payload.class === "string" ||
    typeof payload.ancestry === "string" ||
    typeof payload.level === "number" ||
    typeof payload.level === "string"
  ) {
    return payload;
  }
  return null;
}
