import type { Feat } from "../../../shared/types";

/** Is this extra feat the summoner's bonus evolution feat? */
export function isEvolutionFeat(feat: Pick<Feat, "traits"> | undefined): boolean {
  return Boolean(feat?.traits?.some((trait) => trait.toLowerCase() === "evolution"));
}

/**
 * Choose the summoner's bonus evolution feat. `feats.extras` also holds bonus
 * feats from imports (Pathbuilder extras), so only an existing evolution feat
 * is replaced; every other extra is kept in order.
 */
export function placeEvolutionExtra(
  extras: string[],
  featId: string,
  feats: Record<string, Pick<Feat, "traits"> | undefined>
): string[] {
  const kept = extras.filter((id) => id !== featId && !isEvolutionFeat(feats[id]));
  return [...kept, featId];
}

/** Does the extras list already hold an evolution feat? */
export function hasEvolutionExtra(
  extras: string[],
  feats: Record<string, Pick<Feat, "traits"> | undefined>
): boolean {
  return extras.some((id) => isEvolutionFeat(feats[id]));
}
