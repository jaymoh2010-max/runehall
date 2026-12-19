import type { CharacterCondition, CharacterDraft, DerivedCharacter } from "../../../shared/types";

/** Conditions that carry a numeric value in PF2e. */
export const VALUED_CONDITIONS = new Set([
  "clumsy",
  "doomed",
  "drained",
  "dying",
  "enfeebled",
  "frightened",
  "sickened",
  "slowed",
  "stunned",
  "stupefied",
  "wounded",
]);

export function conditionTakesValue(name: string): boolean {
  return VALUED_CONDITIONS.has(name.trim().toLowerCase());
}

/**
 * Raise or lower a valued condition. Lowering to 0 removes it; conditions
 * without a value are left alone (they are removed explicitly instead).
 */
export function stepConditionValue(
  conditions: CharacterCondition[],
  index: number,
  delta: number
): CharacterCondition[] {
  const target = conditions[index];
  if (!target) return conditions;
  const value = Math.max(0, Math.round(Number(target.value) || 0) + Math.round(delta));
  if (value <= 0) return conditions.filter((_condition, at) => at !== index);
  return conditions.map((condition, at) => (at === index ? { ...condition, value } : condition));
}

/** Add a condition, replacing any existing condition with the same name. */
export function addConditionEntry(
  conditions: CharacterCondition[],
  name: string,
  value: number | null
): CharacterCondition[] {
  const trimmed = name.trim();
  if (!trimmed) return conditions;
  const entry: CharacterCondition = {
    name: trimmed,
    value: conditionTakesValue(trimmed) ? Math.max(1, Math.round(value ?? 1)) : null,
    duration: null,
  };
  return [
    ...conditions.filter((condition) => condition.name.toLowerCase() !== trimmed.toLowerCase()),
    entry,
  ];
}

export interface SlotRow {
  rank: number;
  total: number;
  used: number;
}

/**
 * Ordinary spell slots by rank, excluding the cleric divine font pool, which
 * is tracked separately. Mirrors the full sheet's slot pips.
 */
export function spellSlotRows(
  derived: Pick<DerivedCharacter, "spellSlots" | "divineFontRank" | "divineFontSlots">,
  draft: CharacterDraft
): SlotRow[] {
  return (derived.spellSlots ?? []).flatMap((slotTotal, index) => {
    const rank = index + 1;
    const fontAtRank = derived.divineFontRank === rank ? (derived.divineFontSlots ?? 0) : 0;
    const total = Math.max(0, slotTotal - fontAtRank);
    if (total <= 0) return [];
    const used = Math.max(
      0,
      Math.min(total, Math.round(Number(draft.spells.slotsUsed[String(rank)]) || 0))
    );
    return [{ rank, total, used }];
  });
}

/** Tapping a pip toggles it: tap the last used pip to free it, otherwise fill up to it. */
export function pipTarget(currentUsed: number, pip: number): number {
  return currentUsed === pip + 1 ? pip : pip + 1;
}

/**
 * The character context (feats, spells, items) depends on build choices, not
 * on play state. Keying the context fetch on this avoids a round trip every
 * time HP or a condition changes.
 */
export function contextSignature(draft: CharacterDraft): string {
  const { play: _play, ...rest } = draft;
  return JSON.stringify(rest);
}
