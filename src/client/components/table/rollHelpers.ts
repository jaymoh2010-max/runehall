import { applyRollMode, ROLL_MODE_LABELS, type RollMode } from "../../../shared/dice";
import type { DiceRollMeta, DiceTerm, RollFollowUp, RollResult } from "../../../shared/types";

/** A d20 check made from a character sheet that is not itself a reroll. */
export function canHeroPointReroll(data: RollResult): boolean {
  return (
    !data.concealed &&
    data.d20 !== null &&
    Boolean(data.characterId) &&
    !data.rerollOf &&
    data.rollKind !== "damage" &&
    data.rollKind !== "heal"
  );
}

/**
 * Which follow-ups an attack card offers. With a DC, damage follows a hit and
 * critical damage a critical hit; without one (untargeted), both are offered
 * because the GM adjudicates the result.
 */
export function attackFollowUps(data: RollResult): RollFollowUp[] {
  if (data.rollKind !== "attack" || !data.followUp || data.concealed) return [];
  const result: RollFollowUp[] = [];
  const known = data.degree !== null;
  const hit = data.degree === "success" || data.degree === "critical-success";
  const crit = data.degree === "critical-success";
  if (data.followUp.damage && (!known || (hit && !crit))) result.push(data.followUp.damage);
  if (data.followUp.critical && (!known || crit)) result.push(data.followUp.critical);
  // A critical hit without a separate crit formula still rolls normal damage.
  if (crit && !data.followUp.critical && data.followUp.damage) result.push(data.followUp.damage);
  return result;
}

/** Toast text for a finished roll; secret checks never show their result. */
export function rollOutcomeText(label: string, result: RollResult): string {
  if (result.concealed) return `${label}: secret check sent to the GM.`;
  const degree = result.degree ? ` · ${result.degree.replace("-", " ")}` : "";
  return `${label}: ${result.total}${degree}${result.blind ? " (secret)" : ""}`;
}

/** Optional dice:roll payload fields derived from roll metadata. */
export function rollMetaPayload(meta?: DiceRollMeta): {
  targetTokenIds?: string[];
  rollKind?: DiceRollMeta["rollKind"];
  damage?: DiceRollMeta["damage"];
  characterId?: string;
  blind?: boolean;
  followUp?: DiceRollMeta["followUp"];
} {
  return {
    ...(meta?.targetTokenIds?.length ? { targetTokenIds: meta.targetTokenIds } : {}),
    ...(meta?.rollKind ? { rollKind: meta.rollKind } : {}),
    ...(meta?.damage ? { damage: meta.damage } : {}),
    ...(meta?.characterId ? { characterId: meta.characterId } : {}),
    ...(meta?.blind ? { blind: true } : {}),
    ...(meta?.followUp ? { followUp: meta.followUp } : {}),
  };
}

/** Show the roll mode only when it actually changed the formula. */
export function formatRollLabel(label: string, formula: string, mode: RollMode): string {
  const plain = label.trim() || "Roll";
  if (mode === "normal" || applyRollMode(formula.trim(), mode) === formula.trim()) return plain;
  return `${plain} (${ROLL_MODE_LABELS[mode].toLowerCase()})`;
}

/** Which dice in a term were kept; duplicates are matched by value in order. */
export function dieKeptFlags(term: DiceTerm): boolean[] {
  const remaining = Array.isArray(term.kept) ? [...term.kept] : [...term.results];
  return term.results.map((value) => {
    const index = remaining.indexOf(value);
    if (index < 0) return false;
    remaining.splice(index, 1);
    return true;
  });
}

export const MAX_QUEUED_ROLL_REVEALS = 3;

/**
 * Bound the reveal queue so a large area save cannot queue minutes of
 * overlays. The currently showing reveal stays put; new entries beyond the cap
 * are dropped rather than deferred.
 */
export function enqueueRollReveal<T extends { id: string }>(
  current: T[],
  entry: T,
  limit = MAX_QUEUED_ROLL_REVEALS
): T[] {
  if (current.some((queued) => queued.id === entry.id)) return current;
  if (current.length >= Math.max(1, limit)) return current;
  return [...current, entry];
}
