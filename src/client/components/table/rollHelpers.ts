import { applyRollMode, ROLL_MODE_LABELS, type RollMode } from "../../../shared/dice";
import type { DiceTerm } from "../../../shared/types";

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
