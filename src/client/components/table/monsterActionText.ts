import { conditionModifiers } from "../../../shared/conditions";
import type { SaveKey, TokenCondition } from "../../../shared/types";

/**
 * Format a statblock action cost for display. Source data mixes numbers,
 * numeric strings, durations ("1 minute"), ranges ("1 to 3"), and action types
 * ("reaction", "free"). Only real action counts get the word "action".
 */
export function formatActionCost(
  actions: string | number | null | undefined,
  actionType?: string | null
): string {
  const raw = typeof actions === "number" ? String(actions) : String(actions ?? "").trim();
  if (raw) {
    if (/^\d+$/.test(raw)) return `${raw} action${raw === "1" ? "" : "s"}`;
    if (/^\d+\s*(?:to|or|-|–)\s*\d+$/i.test(raw)) {
      return `${raw.replace(/\s*[-–]\s*/g, " to ")} actions`;
    }
    const lower = raw.toLowerCase();
    if (lower === "reaction") return "Reaction";
    if (lower === "free") return "Free action";
    if (lower === "action") return "Action";
    if (lower === "passive") return "Passive";
    // Durations and other unusual costs are already readable without a noun.
    return raw;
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

/** Append a flat bonus or penalty to a dice formula without rewriting it. */
export function addFlatModifier(formula: string, modifier: number): string {
  if (!modifier) return formula;
  return `${formula}${modifier >= 0 ? "+" : ""}${modifier}`;
}

/** Adjust the DC shown in labels such as "DC 21 basic Fortitude". */
export function adjustDcLabel(label: string, modifier: number): string {
  if (!modifier) return label;
  return label.replace(/DC\s+(\d+)/i, (_match, dc: string) => `DC ${Number(dc) + modifier}`);
}

export interface MonsterConditionPenalties {
  /** Status/circumstance penalty applied to attack rolls (legacy aggregate). */
  attack: number;
  /** Penalty applied to Strength-based melee Strike attack rolls. */
  meleeAttack: number;
  /** Penalty applied to Dexterity-based ranged Strike attack rolls. */
  rangedAttack: number;
  perception: number;
  saves: Record<SaveKey, number>;
  /** Penalty applied to spell attack rolls. */
  spellAttack: number;
  /** Penalty applied to spell and ability DCs. */
  dc: number;
  /** Penalty applied to Strength-based Strike damage. */
  damage: number;
  labels: string[];
  notes: string[];
}

/** Human-readable active condition names, preserving tracked values. */
export function conditionLabels(conditions: TokenCondition[]): string[] {
  return conditions
    .map((condition) => {
      const name = String(condition.name ?? "").trim();
      if (!name) return "";
      const hasTrailingValue = /\s\d+$/.test(name);
      const value = Number(condition.value);
      return condition.value != null && !hasTrailingValue && Number.isFinite(value) && value > 0
        ? `${name} ${value}`
        : name;
    })
    .filter(Boolean);
}

/**
 * Numeric modifiers for the monster-action bench. Frightened/sickened lower all
 * checks and DCs, clumsy lowers Reflex, drained lowers Fortitude, stupefied
 * lowers mental checks and spell DCs, and prone adds its circumstance penalty
 * to attacks. Enfeebled feeds the separate damage modifier.
 */
export function monsterConditionPenalties(
  conditions: TokenCondition[],
  level: number
): MonsterConditionPenalties {
  const mods = conditionModifiers(conditions, { level });
  const mental = Math.min(mods.checks.int, mods.checks.wis, mods.checks.cha);
  return {
    attack: mods.allChecks + mods.attackCircumstance,
    // Checks include status penalties (Frightened/Sickened) plus the
    // ability-specific Enfeebled/Clumsy penalty.
    meleeAttack: mods.checks.str + mods.attackCircumstance,
    rangedAttack: mods.checks.dex + mods.attackCircumstance,
    perception: mods.perception,
    saves: mods.saves,
    spellAttack: mental + mods.attackCircumstance,
    dc: mental,
    damage: mods.damage,
    labels: conditionLabels(conditions),
    notes: mods.notes,
  };
}
