/**
 * Shared legality filters for the deterministic character simulations.
 *
 * These mirror the builder rules that are not encoded as validation errors:
 * ancestry feats must share an ancestry/heritage trait, focus spells must come
 * from the character's class or an explicit class grant, and a character may
 * only hold one archetype dedication until the dedication lockout is modeled.
 */
import { selectedClassGrants } from "../../src/shared/classGrants";
import { heritageFeatTraits } from "../../src/shared/heritage";
import type {
  Ancestry,
  CharacterContext,
  CharacterDraft,
  ClassData,
  Feat,
  Heritage,
  Spell,
} from "../../src/shared/types";

export function ancestryFeatTraitAllowed(
  feat: Feat,
  ancestry: Ancestry | null | undefined,
  heritage: Heritage | null | undefined
): boolean {
  if (feat.category !== "ancestry") return true;
  if (!ancestry) return false;
  const allowed = new Set(
    heritageFeatTraits(heritage, ancestry).map((trait) => trait.trim().toLowerCase())
  );
  if (!allowed.size) return true;
  return feat.traits.some((trait) => allowed.has(trait.trim().toLowerCase()));
}

export function isDedicationFeat(feat: Feat): boolean {
  return (
    feat.category === "class" &&
    (feat.traits.includes("archetype") || feat.traits.includes("dedication")) &&
    /\bdedication\b/i.test(feat.name)
  );
}

export function hasDedication(
  draft: CharacterDraft,
  context: CharacterContext,
  selectedFeats: Feat[] = []
): boolean {
  const ids = new Set([
    ...Object.values(draft.feats.class),
    ...draft.feats.extras,
    ...selectedFeats.map((feat) => feat.id),
  ]);
  for (const id of ids) {
    const feat = selectedFeats.find((entry) => entry.id === id) ?? context.feats[id];
    if (feat && isDedicationFeat(feat)) return true;
  }
  return false;
}

/** Focus spells a class may actually select, including explicit class grants. */
export function focusSpellPool(
  spells: Spell[],
  draft: CharacterDraft,
  classData: ClassData,
  context: CharacterContext
): Spell[] {
  const classTrait = classData.name.trim().toLowerCase();
  const granted = new Set(
    selectedClassGrants(draft, classData, context.deity)
      .spells.filter((spell) => spell.kind === "focus" || spell.kind === "focusCantrip")
      .map((spell) => spell.id)
  );
  return spells.filter(
    (spell) =>
      spell.traits.includes("focus") && (spell.traits.includes(classTrait) || granted.has(spell.id))
  );
}
