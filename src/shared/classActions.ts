import { signed } from "./dice";
import { selectedChoiceOptions } from "./rules";
import type { CharacterDraft, ClassData, DerivedCharacter } from "./types";

export interface ClassActionDamage {
  /** Button label, including the formula and damage type. */
  label: string;
  formula: string;
  type: string;
}

export interface ClassAction {
  id: string;
  name: string;
  actionCost: string;
  summary: string;
  attack?: {
    formula: string;
    bonus: number;
  };
  damage: ClassActionDamage[];
  notes: string[];
}

const KINETIC_ELEMENTS: Record<
  string,
  { name: string; die: number; types: string[]; range: number }
> = {
  air: { name: "Air", die: 6, types: ["electricity", "slashing"], range: 60 },
  earth: { name: "Earth", die: 8, types: ["bludgeoning", "piercing"], range: 30 },
  fire: { name: "Fire", die: 6, types: ["fire"], range: 60 },
  metal: { name: "Metal", die: 8, types: ["piercing", "slashing"], range: 30 },
  water: { name: "Water", die: 8, types: ["bludgeoning", "cold"], range: 30 },
  wood: { name: "Wood", die: 8, types: ["bludgeoning", "vitality"], range: 30 },
};

function hasFeature(derived: DerivedCharacter, name: string): boolean {
  const wanted = name.toLowerCase();
  return derived.features.some((feature) => feature.name.toLowerCase() === wanted);
}

function kineticElements(draft: CharacterDraft, classData: ClassData): string[] {
  const elements = selectedChoiceOptions(draft, classData)
    .map((option) => option.name.replace(/\s+Gate$/i, "").toLowerCase())
    .filter((name) => name in KINETIC_ELEMENTS);
  return [...new Set(elements)];
}

/**
 * Authored rollable class actions. The compendium stores most activities as
 * prose and drops actor-dependent inline damage macros, so these entries carry
 * the published formulas and scaling the sheet needs to roll them.
 */
export function classActionsFor(
  draft: CharacterDraft,
  derived: DerivedCharacter,
  classData: ClassData | null | undefined
): ClassAction[] {
  if (!classData) return [];
  const actions: ClassAction[] = [];
  const className = classData.name.toLowerCase();
  const level = draft.level;

  if (
    className === "thaumaturge" &&
    (hasFeature(derived, "Wand") || hasFeature(derived, "Initiate Benefit (Wand)"))
  ) {
    const dice = 3 + Math.floor((level - 1) / 2);
    const range = level >= 17 ? 180 : level >= 7 ? 120 : 60;
    const notes = [
      "Boosted Fling Magic rolls d6s instead of d4s; the boost recharges at the end of your next turn.",
    ];
    const damage: ClassActionDamage[] = [
      { label: `${dice}d4 damage`, formula: `${dice}d4`, type: "chosen type" },
      { label: `Boosted ${dice}d6`, formula: `${dice}d6`, type: "chosen type" },
    ];
    if (level >= 9) {
      damage.push({
        label: `Intensified ${dice}d4+${level}`,
        formula: `${dice}d4+${level}`,
        type: "chosen type",
      });
      notes.push(
        "Intensify Vulnerability adds a status bonus equal to your level against your Exploit Vulnerability target."
      );
    }
    if (level >= 7) {
      notes.push(
        "Adept: choose a second damage type; a failed save also applies that type's effect."
      );
    }
    if (level >= 17) {
      notes.push("Paragon: choose any damage type and target one creature or a 20-foot burst.");
    }
    actions.push({
      id: "thaumaturge-fling-magic",
      name: "Fling Magic",
      actionCost: "◆◆",
      summary: `Basic Reflex DC ${derived.classDc} · ${range} ft. · chosen damage type`,
      damage,
      notes,
    });
  }

  if (className === "inventor" && hasFeature(derived, "Explode")) {
    const dice = Math.max(2, level);
    const area =
      level >= 15
        ? "5-, 10-, or 15-foot emanation"
        : level >= 7
          ? "5- or 10-foot emanation"
          : "5-foot emanation";
    actions.push({
      id: "inventor-explode",
      name: "Explode",
      actionCost: "◆◆",
      summary: `Basic Reflex DC ${derived.classDc} · ${area}`,
      damage: [{ label: `${dice}d6 fire`, formula: `${dice}d6`, type: "fire" }],
      notes: ["Unstable. Resolve the unstable flat check after the explosion."],
    });
  }

  if (className === "kineticist" && hasFeature(derived, "Extract Element")) {
    const dice = 2 + Math.floor((level - 3) / 2);
    actions.push({
      id: "kineticist-extract-element",
      name: "Extract Element",
      actionCost: "◆",
      summary: `Fortitude DC ${derived.classDc} · 30 ft. · target must match a kinetic element`,
      damage: [{ label: `${dice}d4 untyped`, formula: `${dice}d4`, type: "untyped" }],
      notes: [
        "Success: half damage. Failure: full damage. Critical failure: double damage.",
        "On a success, your impulses bypass the target's elemental immunity or resistance for 5 minutes.",
      ],
    });
  }

  if (className === "kineticist" && hasFeature(derived, "Impulses")) {
    const elements = kineticElements(draft, classData);
    if (elements.length) {
      const dice = 1 + Math.floor((level - 1) / 4);
      const strength = derived.abilityMods.str;
      const constitution = derived.abilityMods.con;
      const damage: ClassActionDamage[] = [];
      for (const elementKey of elements) {
        const element = KINETIC_ELEMENTS[elementKey];
        for (const type of element.types) {
          if (strength !== 0) {
            damage.push({
              label: `${dice}d${element.die}${signed(strength)} ${type} (melee)`,
              formula: `${dice}d${element.die}${signed(strength)}`,
              type,
            });
          }
          damage.push({
            label: `${dice}d${element.die} ${type} (ranged)`,
            formula: `${dice}d${element.die}`,
            type,
          });
        }
      }
      const attackBonus = derived.classDc - 10;
      actions.push({
        id: "kineticist-elemental-blast",
        name: "Elemental Blast",
        actionCost: "◆ or ◆◆",
        summary: `Impulse attack ${signed(attackBonus)} · melee or ranged · ${elements
          .map((key) => KINETIC_ELEMENTS[key].name)
          .join("/")}`,
        attack: { formula: `1d20${signed(attackBonus)}`, bonus: attackBonus },
        damage,
        notes: [
          `Two-action blast: add ${signed(constitution)} status damage. Melee adds Strength.`,
          "Air and fire have a 60-foot range; the other elements have a 30-foot range.",
        ],
      });
    }
  }

  return actions;
}
