import type {
  CharacterContext,
  CharacterDraft,
  DerivedCharacter,
  Spell,
} from "../../../shared/types";
import { isPreparedCasterClass, preparedCantripIds, sourceSpellIds } from "../../../shared/rules";
import { innateUsesRemaining } from "../../../shared/innate";
import {
  castSpell,
  spellCastOptions,
  type SpellCastChoice,
  type SpellCastOption,
  type SpellCastResult,
} from "../../../shared/spellcasting";

/** One spell row on a sheet, tagged with the list it came from. */
export interface SheetSpellEntry {
  group: string;
  /**
   * Typed as present to match the context's index signature; a stale id can
   * still miss at runtime, so callers keep their `spell ?` guards.
   */
  spell: Spell;
  id: string;
}

/** Stable `<select>` value for a cast option (slot rank, resource, downcast rank). */
export function castOptionValue(option: {
  rank: number;
  resource: string;
  castRank?: number;
}): string {
  const suffix =
    option.castRank !== undefined && option.castRank !== option.rank ? `:${option.castRank}` : "";
  return `${option.rank}:${option.resource}${suffix}`;
}

export function castChoiceFromValue(value: string): SpellCastChoice | null {
  const [rankText, resource, castRankText] = value.split(":");
  if (!resource) return null;
  const castRank = Number(castRankText);
  return {
    rank: Number(rankText),
    resource: resource as SpellCastChoice["resource"],
    ...(castRankText && Number.isFinite(castRank) ? { castRank } : {}),
  };
}

/**
 * Every spell the sheet lists, grouped the way the full sheet shows them.
 * Prepared casters list a spell in their book and again in today's
 * preparations; the prepared copy wins. Innate copies spend a different
 * resource, so they stay visible alongside another copy of the same spell.
 */
export function sheetSpellEntries(
  draft: CharacterDraft,
  context: CharacterContext,
  derived: Pick<DerivedCharacter, "grantedSpells" | "animistApparitions"> | null
): SheetSpellEntry[] {
  const preparedCaster = isPreparedCasterClass(context.classData?.name);
  const grantedGroups = (derived?.grantedSpells ?? []).map((spell) => ({
    label:
      spell.kind === "focus" || spell.kind === "focusCantrip"
        ? "Focus"
        : spell.kind === "curriculum"
          ? "Curriculum"
          : "Granted",
    ids: [spell.id],
  }));
  const groups: { label: string; ids: string[] }[] = [
    {
      label: preparedCaster ? "Prepared cantrips" : "Cantrips",
      ids: preparedCantripIds(draft, context),
    },
    { label: "Prepared", ids: draft.spells.prepared },
    { label: "Studious", ids: draft.spells.studiousPrepared },
    {
      label: "Apparition",
      ids: (derived?.animistApparitions?.repertoire ?? []).map((entry) => entry.spell.id),
    },
    { label: "Spells", ids: sourceSpellIds(draft, context.classData ?? null) },
    {
      label: "Multiclass",
      ids: [...draft.spells.multiclassCantrips, ...draft.spells.multiclassSpells],
    },
    { label: "Focus", ids: draft.spells.focus },
    { label: "Innate", ids: draft.spells.innate },
    { label: "Rituals", ids: draft.spells.rituals },
    ...grantedGroups,
  ];
  const seen = new Set<string>();
  return groups.flatMap((group) =>
    [...new Set(group.ids)]
      .filter((id) => {
        if (group.label === "Innate") return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((id) => ({
        group: group.label,
        spell: context.spells[id],
        id,
      }))
  );
}

type CastDerived = Pick<DerivedCharacter, "focusPointsMax" | "multiclassCaster"> | null;

function castOpts(group: string, draft: CharacterDraft, spell: Spell, derived: CastDerived) {
  return {
    focus: group === "Focus",
    focusPointsMax: derived?.focusPointsMax ?? 0,
    innate: group === "Innate",
    innateRemaining: group === "Innate" ? innateUsesRemaining(draft, spell) : undefined,
    multiclass: group === "Multiclass",
    multiclassCasting: derived?.multiclassCaster?.casting,
    multiclassSlots: derived?.multiclassCaster?.spellSlots ?? [],
    multiclassSlotsUsed: draft.spells.multiclassSlotsUsed,
  };
}

/** Cast options for a sheet spell row, using the row's group to pick the resource. */
export function sheetSpellCastOptions(
  spell: Spell,
  group: string,
  draft: CharacterDraft,
  context: CharacterContext,
  derived: CastDerived
): SpellCastOption[] {
  return spellCastOptions(spell, draft, context, castOpts(group, draft, spell, derived));
}

/** Spend the chosen resource for a sheet spell row; null when it is unavailable. */
export function castSheetSpell(
  draft: CharacterDraft,
  spell: Spell,
  group: string,
  context: CharacterContext,
  choice: SpellCastChoice,
  derived: CastDerived
): SpellCastResult | null {
  return castSpell(draft, spell, context, choice, castOpts(group, draft, spell, derived));
}
