import type { Monster } from "./types";

export type MonsterTemplate = "standard" | "elite" | "weak";

export const MONSTER_TEMPLATE_LABELS: Record<MonsterTemplate, string> = {
  standard: "Standard",
  // The low-level level exceptions make a fixed (+1/-1) label misleading.
  elite: "Elite",
  weak: "Weak",
};

/** Recover the template from the generated token name. */
export function monsterTemplateFromName(name: string): MonsterTemplate {
  // Group placement appends a number ("Goblin Warrior (Elite) 2"), so allow
  // a trailing counter after the template tag.
  if (/\(elite\)(?:\s+\d+)?\s*$/i.test(name)) return "elite";
  if (/\(weak\)(?:\s+\d+)?\s*$/i.test(name)) return "weak";
  return "standard";
}

/** Parse a template from untrusted input; anything else is standard. */
export function parseMonsterTemplate(value: unknown): MonsterTemplate {
  return value === "elite" || value === "weak" ? value : "standard";
}

/** Drop a trailing "(Elite)" / "(Weak)" tag so a new one can be applied. */
export function stripMonsterTemplateTag(name: string): string {
  return String(name ?? "")
    .replace(/\s*\((elite|weak)\)\s*$/i, "")
    .trim();
}

/** A combatant or token name carrying the template tag the table reads back. */
export function monsterTemplateName(name: string, template: MonsterTemplate): string {
  const base = stripMonsterTemplateTag(name);
  if (template === "standard") return base;
  return `${base} (${template === "elite" ? "Elite" : "Weak"})`;
}

function clampLevel(level: number): number {
  return Math.max(-1, Math.min(25, Math.round(level)));
}

/** Add a modifier to a printed damage formula while preserving its type. */
export function adjustMonsterDamage(damage: string, delta: number): string {
  if (!delta) return damage;
  const text = String(damage || "");
  const flat = text.match(/^(\d+)(\s+.*)?$/);
  if (flat) {
    return `${Math.max(1, Number(flat[1]) + delta)}${flat[2] ?? ""}`;
  }
  const match = text.match(/^(\d+d\d+)([+-]\d+)?(\s+.*)?$/i);
  if (!match) return damage;
  const base = Number(match[2] ?? 0) + delta;
  const suffix = match[3] ?? "";
  return `${match[1]}${base > 0 ? `+${base}` : base < 0 ? `${base}` : ""}${suffix}`;
}

function adjustSkill(value: Monster["skills"][string], delta: number) {
  if (typeof value === "number") return Math.max(0, value + delta);
  if (!value || typeof value !== "object") return value;
  if (typeof value.mod === "number") return { ...value, mod: value.mod + delta };
  if (typeof value.base === "number") return { ...value, base: value.base + delta };
  return value;
}

/** HP adjustment from the Monster Core elite/weak tables. */
function templateHpDelta(level: number, template: MonsterTemplate): number {
  if (template === "elite") {
    if (level <= 1) return 10;
    if (level <= 4) return 15;
    if (level <= 19) return 20;
    return 30;
  }
  if (level <= 2) return -10;
  if (level <= 5) return -15;
  if (level <= 20) return -20;
  return -30;
}

function adjustProseDc(description: string, delta: number): string {
  return String(description ?? "").replace(/\bDC\s*(\d+)/gi, (_match, value: string) => {
    const next = Math.max(1, Number(value) + delta);
    return `DC ${next}`;
  });
}

/**
 * Shift a nullable spellcasting number by the template delta. A missing value
 * (for example a ritual-only entry) stays missing.
 */
function adjustSpellcastingNumber(
  value: number | null,
  delta: number,
  minimum: number
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  return Math.max(minimum, value + delta);
}

/**
 * Apply the PF2e elite or weak adjustment. The template changes the level
 * using the low-level exceptions, shifts AC, saves, Perception, attacks,
 * skills, spellcasting DCs/attack modifiers, and damage by 2, changes HP using
 * the starting-level table, and uses +4/-4 damage for limited-use abilities
 * such as ranked spells.
 *
 * Strikes are scaled only through `attacks`; spell and other ability damage is
 * scaled through `abilities` so a Strike is never adjusted twice.
 */
export function applyMonsterTemplate(monster: Monster, template: MonsterTemplate): Monster {
  if (template === "standard") return monster;
  const delta = template === "elite" ? 2 : -2;
  const levelDelta =
    template === "elite" ? (monster.level <= 0 ? 2 : 1) : monster.level <= 1 ? -2 : -1;
  const level = clampLevel(monster.level + levelDelta);
  const hpDelta = templateHpDelta(monster.level, template);
  return {
    ...monster,
    id: monster.id,
    name: `${monster.name} (${template === "elite" ? "Elite" : "Weak"})`,
    level,
    hp: Math.max(1, monster.hp + hpDelta),
    ac: Math.max(1, monster.ac + delta),
    fortitude: monster.fortitude + delta,
    reflex: monster.reflex + delta,
    will: monster.will + delta,
    perception: monster.perception + delta,
    skills: Object.fromEntries(
      Object.entries(monster.skills ?? {}).map(([skill, value]) => [
        skill,
        adjustSkill(value, delta),
      ])
    ),
    attacks: (monster.attacks ?? []).map((attack) => ({
      ...attack,
      bonus: attack.bonus + delta,
      damage: adjustMonsterDamage(attack.damage, delta),
    })),
    spellcasting: (monster.spellcasting ?? []).map((entry) => ({
      ...entry,
      attack: adjustSpellcastingNumber(entry.attack, delta, 0),
      dc: adjustSpellcastingNumber(entry.dc, delta, 1),
    })),
    abilities: (monster.abilities ?? []).map((ability) => {
      // Cantrips are reusable and use the normal +2/-2. Ranked spells and
      // limited-use abilities use +4/-4 damage.
      const limitedUse =
        ability.type === "spell" && typeof ability.rank === "number" && ability.rank > 0;
      const damageDelta = limitedUse ? delta * 2 : delta;
      return {
        ...ability,
        description: adjustProseDc(ability.description, delta),
        damage: ability.damage?.map((part) => ({
          ...part,
          formula: adjustMonsterDamage(part.formula, damageDelta),
        })),
      };
    }),
    traits: [...monster.traits.filter((trait) => trait !== "elite" && trait !== "weak"), template],
  };
}

/** The damage formula without its trailing type words. */
export function monsterDamageFormula(damage: string): string {
  const match = String(damage || "")
    .trim()
    .match(/^(\d+d\d+(?:[+-]\d+)?|\d+)/i);
  return match?.[1] ?? "1d4";
}
