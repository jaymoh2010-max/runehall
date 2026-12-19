import type { Monster } from "./types";

const summonTraits: Record<string, string[]> = {
  "spell:4YnON9JHYqtLzccu": ["animal"],
  "spell:lKcsmeOrgHtK4xQa": ["construct"],
  "spell:hs7h8f4Z1ZNdUt3s": ["fey"],
  "spell:jSRAyd57kd4WZ4yE": ["plant", "fungus"],
  "spell:9WGeBwIIbbUuWKq0": ["undead"],
  "spell:lpT6LotUaQPfinjj": ["elemental"],
  "spell:lTDixrrNKaCvLKwX": ["celestial"],
  "spell:kghwmH3tQjMIhdH1": ["dragon"],
  "spell:i1TvBID5QLyXrUCa": ["aberration"],
  "spell:29ytKctjg7qSW2ff": ["fiend"],
  "spell:e9UJoVYUd5kJWUpi": ["giant"],
  "spell:ZbEHglw5tkJ3grQZ": ["monitor"],
};

const levelCaps = [-1, 1, 2, 3, 5, 7, 9, 11, 13, 15];

export function summonLevelCap(spellId: string, rank: number): number | undefined {
  return Object.hasOwn(summonTraits, spellId) ? levelCaps[rank - 1] : undefined;
}

export function summonCreatureTraits(spellId: string): string[] {
  return Object.hasOwn(summonTraits, spellId) ? summonTraits[spellId] : [];
}

export function isEligibleSummon(spellId: string, rank: number, monster: Monster): boolean {
  const cap = summonLevelCap(spellId, rank);
  return (
    cap !== undefined &&
    monster.rarity === "common" &&
    monster.level <= cap &&
    monster.traits.some((trait) => summonCreatureTraits(spellId).includes(trait.toLowerCase()))
  );
}
