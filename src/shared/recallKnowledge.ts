/**
 * Recall Knowledge about a creature (GM Core, "DCs by Level" and "Identifying
 * Creatures"). The DC is the creature's level-based DC adjusted for rarity;
 * the skill comes from the creature's traits. An applicable Lore is easier.
 * This is a GM reference only: Runehall never rolls or resolves it for you.
 */

/** GM Core table 10-5: DCs by level, -1 through 25. */
const DC_BY_LEVEL: Record<number, number> = {
  [-1]: 13,
  0: 14,
  1: 15,
  2: 16,
  3: 18,
  4: 19,
  5: 20,
  6: 22,
  7: 23,
  8: 24,
  9: 26,
  10: 27,
  11: 28,
  12: 30,
  13: 31,
  14: 32,
  15: 34,
  16: 35,
  17: 36,
  18: 38,
  19: 39,
  20: 40,
  21: 42,
  22: 44,
  23: 46,
  24: 48,
  25: 50,
};

/** Rarity adjustments: uncommon is hard, rare very hard, unique incredibly hard. */
const RARITY_ADJUSTMENT: Record<string, number> = {
  common: 0,
  uncommon: 2,
  rare: 5,
  unique: 10,
};

/** Creature traits and the skills that identify them (GM Core table 10-6). */
const TRAIT_SKILLS: Record<string, string[]> = {
  aberration: ["Occultism"],
  animal: ["Nature"],
  astral: ["Occultism"],
  beast: ["Arcana", "Nature"],
  celestial: ["Religion"],
  construct: ["Arcana", "Crafting"],
  dragon: ["Arcana"],
  dream: ["Occultism"],
  elemental: ["Arcana", "Nature"],
  ethereal: ["Occultism"],
  fey: ["Nature"],
  fiend: ["Religion"],
  fungus: ["Nature"],
  giant: ["Society"],
  humanoid: ["Society"],
  monitor: ["Religion"],
  ooze: ["Occultism"],
  plant: ["Nature"],
  spirit: ["Occultism"],
  undead: ["Religion"],
};

export function levelBasedDc(level: number): number {
  const rounded = Number.isFinite(level) ? Math.round(level) : 0;
  const clamped = Math.max(-1, Math.min(25, rounded));
  return DC_BY_LEVEL[clamped];
}

export function rarityAdjustment(rarity: string | null | undefined): number {
  return RARITY_ADJUSTMENT[String(rarity ?? "common").toLowerCase()] ?? 0;
}

export function recallKnowledgeSkills(traits: readonly string[]): string[] {
  const skills = new Set<string>();
  for (const trait of traits) {
    for (const skill of TRAIT_SKILLS[trait.toLowerCase()] ?? []) skills.add(skill);
  }
  return [...skills].sort();
}

export interface RecallKnowledgeInfo {
  dc: number;
  /** Rarity name when it adjusted the DC. */
  rarity: string | null;
  skills: string[];
  /** DC with an applicable but broad Lore (−2) and a specific Lore (−5). */
  loreDc: { broad: number; specific: number };
}

export function recallKnowledgeFor(creature: {
  level: number;
  rarity?: string | null;
  traits?: readonly string[];
}): RecallKnowledgeInfo {
  const adjustment = rarityAdjustment(creature.rarity);
  const dc = levelBasedDc(creature.level) + adjustment;
  return {
    dc,
    rarity: adjustment ? String(creature.rarity).toLowerCase() : null,
    skills: recallKnowledgeSkills(creature.traits ?? []),
    loreDc: { broad: dc - 2, specific: dc - 5 },
  };
}
