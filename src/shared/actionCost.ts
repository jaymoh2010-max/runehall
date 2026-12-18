/**
 * Format an action cost for display. Source data mixes action glyphs, numbers,
 * numeric strings, durations ("1 minute"), ranges ("1 to 3"), and action types
 * ("reaction", "free"). Plain action counts always get the word "action" so
 * players do not need to translate glyphs or raw compendium values.
 */
function actionCountLabel(count: number): string {
  return `${count} action${count === 1 ? "" : "s"}`;
}

function formatGlyphCost(raw: string): string | null {
  if (!/[◆◇]/.test(raw)) return null;
  const expanded = raw.replace(/[◆◇]+/g, (glyphs) => actionCountLabel(glyphs.length));
  return expanded.replace(
    /(\d+)\s+actions?\s+(or|to)\s+(\d+)\s+actions?/gi,
    (_match, left: string, separator: string, right: string) =>
      `${left} ${separator.toLowerCase()} ${right} actions`
  );
}

/** One piece of an action-cost icon: a run of action diamonds, a reaction, a free action, or a joiner. */
export type ActionGlyphPart =
  | { kind: "actions"; count: number }
  | { kind: "reaction" }
  | { kind: "free" }
  | { kind: "joiner"; text: string };

/**
 * Break a formatted action cost (see `formatActionCost`) into icon parts.
 * Returns an empty list for costs that are not measured in actions, such as
 * durations ("1 minute") or passive abilities.
 */
export function actionCostGlyphs(text: string): ActionGlyphPart[] {
  const parts = parseActionCostGlyphs(text);
  // PF2e activities use one to three actions; longer counts read better as text.
  return parts.every((part) => part.kind !== "actions" || (part.count >= 1 && part.count <= 3))
    ? parts
    : [];
}

function parseActionCostGlyphs(text: string): ActionGlyphPart[] {
  const clean = text.trim().toLowerCase();
  const actionsOnly = clean.match(/^(\d+) actions?$/);
  if (actionsOnly) return [{ kind: "actions", count: Number(actionsOnly[1]) }];
  const range = clean.match(/^(\d+) (to|or) (\d+) actions$/);
  if (range) {
    return [
      { kind: "actions", count: Number(range[1]) },
      { kind: "joiner", text: range[2] === "to" ? "–" : "/" },
      { kind: "actions", count: Number(range[3]) },
    ];
  }
  if (clean === "reaction") return [{ kind: "reaction" }];
  if (clean === "free action") return [{ kind: "free" }];
  const reactionOr = clean.match(/^reaction or (\d+) actions?$/);
  if (reactionOr) {
    return [
      { kind: "reaction" },
      { kind: "joiner", text: "/" },
      { kind: "actions", count: Number(reactionOr[1]) },
    ];
  }
  return [];
}

export function formatActionCost(
  actions: string | number | null | undefined,
  actionType?: string | null
): string {
  const raw = typeof actions === "number" ? String(actions) : String(actions ?? "").trim();
  if (raw) {
    const glyph = formatGlyphCost(raw);
    if (glyph) return glyph;
    const compact = raw.replace(/\s+/g, " ");
    if (/^\d+$/.test(compact)) return actionCountLabel(Number(compact));
    if (/^\d+\s*(?:to|or|-|–)\s*\d+$/i.test(compact)) {
      return `${compact.replace(/\s*[-–]\s*/g, " to ")} actions`;
    }
    if (/^\d+\s+actions?$/i.test(compact)) {
      return actionCountLabel(Number(compact.match(/^\d+/)![0]));
    }
    if (/^\d+\s*(?:to|or|-|–)\s*\d+\s+actions?$/i.test(compact)) {
      return `${compact.replace(/\s*[-–]\s*/g, " to ").replace(/\s+actions?$/i, "")} actions`;
    }
    const lower = compact.toLowerCase();
    if (lower === "reaction") return "Reaction";
    if (lower === "free" || lower === "free action") return "Free action";
    if (lower === "action") return "Action";
    if (lower === "passive") return "Passive";
    if (/^reaction\s+or\s+\d+(\s+actions?)?$/i.test(compact)) {
      const count = Number(compact.match(/\d+/)![0]);
      return `Reaction or ${actionCountLabel(count)}`;
    }
    // Durations and other unusual costs are already readable without a noun.
    return compact;
  }
  const type = String(actionType ?? "")
    .trim()
    .toLowerCase();
  if (!type || type === "passive") return type === "passive" ? "Passive" : "Ability";
  if (type === "action") return "Action";
  if (type === "reaction") return "Reaction";
  if (type === "free") return "Free action";
  return type.charAt(0).toUpperCase() + type.slice(1);
}
