import { conditionBaseName, conditionNameWithoutValue, conditionNumericValue } from "./tokens";
import { resetItemUses } from "./itemActivation";
import { advanceAfflictionDuration } from "./afflictions";
import type { CharacterCondition, CharacterDraft, DerivedCharacter } from "./types";

export interface LongRestOptions {
  /** An uncomfortable or interrupted night halves natural healing (minimum 1). */
  rough?: boolean;
  /** Mark today's spell preparations as still needing confirmation. */
  preparedCaster?: boolean;
}

export interface LongRestSummary {
  /** Natural healing before the maximum-HP cap. */
  healing: number;
  /** Hit Points actually regained after the cap. */
  healed: number;
  hpBefore: number;
  hpAfter: number;
  maxHp: number;
  tempHpCleared: number;
  focusBefore: number;
  focusAfter: number;
  focusMax: number;
  slotsRestored: number;
  divineFontRestored: number;
  removedConditions: string[];
  reducedConditions: { name: string; from: number; to: number }[];
  afflictionsEnded: string[];
  shieldLowered: boolean;
}

export interface LongRestResult {
  draft: CharacterDraft;
  summary: LongRestSummary;
}

type RestDerived = Pick<DerivedCharacter, "maxHp" | "abilityMods" | "focusPointsMax">;

/**
 * PF2e natural healing from an 8-hour rest: Constitution modifier (minimum 1)
 * multiplied by level. An uncomfortable rest can halve this, minimum 1 HP.
 */
export function longRestHealing(
  draft: CharacterDraft,
  derived: Pick<DerivedCharacter, "abilityMods">,
  rough = false
): number {
  const base = Math.max(1, derived.abilityMods.con) * Math.max(1, draft.level);
  return rough ? Math.max(1, Math.ceil(base / 2)) : base;
}

function maxHpAfterDrainedRecovery(
  conditions: CharacterCondition[],
  maxHp: number,
  level: number
): number {
  const drained = conditions.reduce((highest, condition) => {
    if (conditionBaseName(condition.name) !== "drained") return highest;
    return Math.max(highest, conditionNumericValue(condition) ?? 0);
  }, 0);
  // Rest reduces drained by one (or removes drained 1), which restores one
  // level's worth of maximum HP. Wounded only clears at the new full HP.
  return maxHp + (drained > 0 ? Math.max(1, level) : 0);
}

function restoreConditions(
  conditions: CharacterCondition[],
  hpAfter: number,
  maxHp: number,
  level: number
): {
  conditions: CharacterCondition[];
  removed: string[];
  reduced: { name: string; from: number; to: number }[];
} {
  const next: CharacterCondition[] = [];
  const removed: string[] = [];
  const reduced: { name: string; from: number; to: number }[] = [];
  const hadDying = conditions.some((condition) => conditionBaseName(condition.name) === "dying");
  const woundedMaxHp = maxHpAfterDrainedRecovery(conditions, maxHp, level);

  for (const condition of conditions) {
    const name = conditionBaseName(condition.name);
    if (name === "fatigued") {
      removed.push(condition.name);
      continue;
    }
    if ((name === "dying" || name === "unconscious") && hpAfter > 0) {
      removed.push(condition.name);
      continue;
    }
    if (name === "wounded" && hpAfter >= woundedMaxHp) {
      removed.push(condition.name);
      continue;
    }
    if (name === "doomed" || name === "drained") {
      // A condition entered as plain "Drained" or "Doomed" counts as 1.
      const value = conditionNumericValue(condition) ?? 1;
      if (value <= 1) {
        removed.push(condition.name);
        continue;
      }
      const baseName = conditionNameWithoutValue(condition.name);
      reduced.push({ name: baseName, from: value, to: value - 1 });
      next.push({ ...condition, name: baseName, value: value - 1 });
      continue;
    }
    next.push(condition);
  }

  // Losing the dying condition increases wounded by 1 (or starts it at 1).
  // A rest that ends at full HP removes wounded instead, matching the normal
  // full-HP recovery rule.
  if (hadDying && hpAfter > 0 && hpAfter < woundedMaxHp) {
    const woundedCondition = next.find(
      (condition) => conditionBaseName(condition.name) === "wounded"
    );
    const woundedValue = woundedCondition
      ? Math.max(1, conditionNumericValue(woundedCondition) ?? 1)
      : 0;
    for (let index = next.length - 1; index >= 0; index -= 1) {
      if (conditionBaseName(next[index].name) === "wounded") next.splice(index, 1);
    }
    next.push({ name: "Wounded", value: woundedValue + 1, duration: null });
  }

  return { conditions: next, removed, reduced };
}

/**
 * Apply PF2e rest and daily preparations to a character draft. This is a pure
 * helper: the input draft is not modified.
 *
 * - Heals CON modifier (minimum 1) x level, capped at maximum HP.
 * - Clears temporary HP, resets spell slots, divine font, focus points, and
 *   lowers the shield.
 * - Removes fatigued; reduces doomed and drained by 1; removes wounded when
 *   the character is at full HP; clears dying and unconscious once above 0 HP.
 * - Leaves the prepared list, hero points, XP, and unrelated conditions alone;
 *   prepared casters are marked as needing to confirm today's preparations.
 */
export function applyLongRest(
  draft: CharacterDraft,
  derived: RestDerived,
  options: LongRestOptions = {}
): LongRestResult {
  const maxHp = Math.max(1, Math.round(derived.maxHp));
  const hpBefore =
    draft.play.hp === null ? maxHp : Math.max(0, Math.min(maxHp, Math.round(draft.play.hp)));
  const focusMax = Math.max(0, Math.min(3, Math.round(derived.focusPointsMax)));
  const focusBefore = Math.max(0, Math.min(focusMax, Math.round(draft.play.focusPoints)));
  const dead = draft.play.conditions.some(
    (condition) => conditionBaseName(condition.name) === "dead"
  );
  if (dead) {
    return {
      draft,
      summary: {
        healing: 0,
        healed: 0,
        hpBefore,
        hpAfter: hpBefore,
        maxHp,
        tempHpCleared: 0,
        focusBefore,
        focusAfter: focusBefore,
        focusMax,
        slotsRestored: 0,
        divineFontRestored: 0,
        removedConditions: [],
        reducedConditions: [],
        afflictionsEnded: [],
        shieldLowered: false,
      },
    };
  }
  const healing = longRestHealing(draft, derived, options.rough);
  const hpAfter = Math.min(maxHp, hpBefore + healing);
  const healed = hpAfter - hpBefore;
  const conditionResult = restoreConditions(draft.play.conditions, hpAfter, maxHp, draft.level);
  const slotsRestored = Object.values(draft.spells.slotsUsed).reduce(
    (total, value) => total + Math.max(0, Math.round(Number(value) || 0)),
    0
  );
  const afflictionsEnded: string[] = [];
  const afflictions = draft.play.afflictions.flatMap((entry) => {
    // An eight-hour rest counts against maximum durations such as "1 day".
    const next = advanceAfflictionDuration(entry, 8 * 60 * 60);
    if (next) return [next];
    afflictionsEnded.push(entry.name);
    return [];
  });

  return {
    draft: resetItemUses({
      ...draft,
      spells: {
        ...draft.spells,
        divineFontUsed: 0,
        slotsUsed: {},
        preparedUsed: {},
        fontUsed: {},
        innateUsed: {},
        studiousUsed: {},
        apparitionUsed: {},
        multiclassSlotsUsed: {},
        castLog: [],
        preparationsPending: options.preparedCaster === true,
      },
      play: {
        ...draft.play,
        hp: hpAfter,
        tempHp: 0,
        focusPoints: focusMax,
        conditions: conditionResult.conditions,
        afflictions,
        sustainedSpells: [],
        treatWoundsImmune: false,
        // Battle Medicine immunity lasts 1 day (1 hour with Robust Health),
        // which can outlast an 8-hour rest. Daily preparations clear it via
        // clearRecoveryImmunities(), so resting must not reset it here.
        shieldRaised: false,
      },
    }),
    summary: {
      healing,
      healed,
      hpBefore,
      hpAfter,
      maxHp,
      tempHpCleared: Math.max(0, Math.round(draft.play.tempHp)),
      focusBefore,
      focusAfter: focusMax,
      focusMax,
      slotsRestored,
      divineFontRestored: Math.max(0, Math.round(draft.spells.divineFontUsed)),
      removedConditions: conditionResult.removed,
      reducedConditions: conditionResult.reduced,
      afflictionsEnded,
      shieldLowered: draft.play.shieldRaised,
    },
  };
}
