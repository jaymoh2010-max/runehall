import {
  animistApparitionInfo,
  casterInfo,
  divineFontInfo,
  isCantripPrepared,
  isPreparedCasterClass,
  knownSpellRanks,
  ordinarySpellSlotsFor,
  preparedEntries,
  preparedUsedKey,
  studiousSlotInfoFor,
  wizardHasCurriculum,
} from "./rules";
import { consumeInnateUse } from "./innate";
import { resetItemUses } from "./itemActivation";
import { psiAmpDamageFor, psiAmpFor } from "./psiAmps";
import { selectedClassGrants } from "./classGrants";
import { focusSpentSinceRefocus } from "./refocus";
import type { CharacterContext, CharacterDraft, Spell, SpellCastRecord } from "./types";

export type SpellCastResource =
  | "cantrip"
  | "focus"
  | "font"
  | "slot"
  | "multiclass"
  | "innate"
  | "studious"
  | "apparition"
  | "amp";

export interface SpellCastOption {
  /** Slot rank used for the cast. */
  rank: number;
  /**
   * Effective spell rank when a lower-rank spell is cast from a higher slot.
   * Omitted when the slot rank and spell rank are the same.
   */
  castRank?: number;
  resource: SpellCastResource;
  /** Remaining uses, or null when the resource is unlimited (cantrips). */
  remaining: number | null;
  label: string;
}

export interface SpellCastChoice {
  rank: number;
  resource: SpellCastResource;
  /** Effective spell rank for a higher-slot downcast. */
  castRank?: number;
}

export interface SpellCastResult {
  draft: CharacterDraft;
  option: SpellCastOption;
}

export interface SpellDamagePart {
  formula: string;
  type: string;
  persistent?: boolean;
  splash?: boolean;
  healing?: boolean;
  rankScaled?: boolean;
}

export type SpellHeightenReason =
  | "no-base-damage"
  | "no-heightening"
  | "fixed-heightening"
  | "variable-actions"
  | "prose-only"
  | "data-conflict"
  | "unscalable-formula";

export interface SpellDamageAtRank {
  rank: number;
  baseRank: number;
  steps: number;
  parts: SpellDamagePart[];
  supported: boolean;
  reason?: SpellHeightenReason;
  areaDelta: number | null;
}

/**
 * Heightening rows whose structured interval disagrees with the printed
 * "Heightened" prose. Keep them manual until the data is corrected.
 */
const HEIGHTENING_CONFLICTS = new Set<string>();

const SIMPLE_FORMULA = /^(\d*)d(\d+)([+-]\d+)?$/i;
const FLAT_FORMULA = /^([+-]?\d+)$/;

function clampInt(value: unknown, min: number, max: number): number {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, number));
}

/** Effective rank for an automatically heightened cantrip. */
export function cantripCastRank(level: number): number {
  return clampInt(Math.ceil(clampInt(level, 1, 20) / 2), 1, 10);
}

/** Focus spells heighten to half level, but never below their printed rank. */
export function focusCastRank(spellRank: number, level: number): number {
  return Math.max(clampInt(spellRank, 1, 10), cantripCastRank(level));
}

export function spellCastOptionAvailable(option: SpellCastOption | undefined): boolean {
  return Boolean(option && (option.remaining === null || option.remaining > 0));
}

function canAmpSpell(draft: CharacterDraft, context: CharacterContext, spellId: string): boolean {
  if (context.classData?.name.toLowerCase() !== "psychic") return false;
  if (!psiAmpFor(spellId)) return false;
  if (draft.spells.focus.includes(spellId)) return true;
  return selectedClassGrants(draft, context.classData, context.deity).spells.some(
    (spell) => spell.id === spellId && spell.kind === "focusCantrip"
  );
}

export function spellCastOptions(
  spell: Spell,
  draft: CharacterDraft,
  context: CharacterContext,
  opts: {
    focus?: boolean;
    focusPointsMax?: number;
    innate?: boolean;
    innateRemaining?: number | null;
    multiclass?: boolean;
    multiclassCasting?: "prepared" | "spontaneous";
    multiclassSlots?: number[];
    multiclassSlotsUsed?: Record<string, number>;
  } = {}
): SpellCastOption[] {
  if (spell.ritual) return [];
  // Focus spells never spend ordinary, innate, or multiclass slots.
  if (!opts.focus && spell.traits.includes("focus")) return [];
  const level = clampInt(draft.level, 1, 20);

  if (opts.innate) {
    const remaining = opts.innateRemaining === undefined ? 1 : opts.innateRemaining;
    return [
      {
        rank: spell.rank === 0 ? cantripCastRank(level) : Math.max(1, spell.rank),
        resource: "innate",
        remaining,
        label:
          remaining === null
            ? "Innate (at will)"
            : `Innate use (${Math.max(0, Math.round(remaining))} left)`,
      },
    ];
  }

  if (opts.focus) {
    // Focus cantrips are cast at will and never spend a Focus Point. Psychic
    // focus cantrips can still be amped by spending one.
    if (spell.rank === 0) {
      const options: SpellCastOption[] = [
        {
          rank: cantripCastRank(level),
          resource: "cantrip",
          remaining: null,
          label: "Focus cantrip (at will)",
        },
      ];
      if (canAmpSpell(draft, context, spell.id)) {
        const max = clampInt(opts.focusPointsMax ?? 0, 0, 3);
        options.push({
          rank: cantripCastRank(level),
          resource: "amp",
          remaining: clampInt(draft.play.focusPoints, 0, max),
          label: "Amp (1 Focus)",
        });
      }
      return options;
    }
    // A focus spell can't be cast if its printed (minimum) rank is greater
    // than half your level rounded up.
    if (spell.rank > cantripCastRank(level)) return [];
    const max = clampInt(opts.focusPointsMax ?? 0, 0, 3);
    return [
      {
        rank: focusCastRank(spell.rank, level),
        resource: "focus",
        remaining: clampInt(draft.play.focusPoints, 0, max),
        label: "Focus point",
      },
    ];
  }

  if (spell.rank === 0) {
    if (!opts.multiclass && !isCantripPrepared(draft, context, spell.id)) return [];
    const options: SpellCastOption[] = [
      {
        rank: cantripCastRank(level),
        resource: "cantrip",
        remaining: null,
        label: "Cantrip",
      },
    ];
    if (canAmpSpell(draft, context, spell.id)) {
      const max = clampInt(opts.focusPointsMax ?? 0, 0, 3);
      options.push({
        rank: cantripCastRank(level),
        resource: "amp",
        remaining: clampInt(draft.play.focusPoints, 0, max),
        label: "Amp (1 Focus)",
      });
    }
    return options;
  }

  if (opts.multiclass) {
    const slots = opts.multiclassSlots ?? [];
    const options: SpellCastOption[] = [];
    const baseRank = Math.max(1, spell.rank);
    const pushOption = (rank: number, castRank: number) => {
      const slotCount = Math.max(0, Math.round(slots[rank - 1] ?? 0));
      const used = clampInt(opts.multiclassSlotsUsed?.[String(rank)], 0, slotCount);
      const remaining = Math.max(0, slotCount - used);
      if (remaining <= 0) return;
      options.push({
        rank,
        ...(castRank !== rank ? { castRank } : {}),
        resource: "multiclass",
        remaining,
        label:
          castRank === rank
            ? `Dedication rank ${rank} slot`
            : `Dedication rank ${rank} slot (cast at rank ${castRank})`,
      });
    };
    // Prepared dedications heighten by preparing the spell in a higher slot.
    // Spontaneous dedications know the spell at its printed rank but can spend
    // a higher-rank slot to cast it lower without heightening it.
    if (opts.multiclassCasting === "spontaneous") {
      pushOption(baseRank, baseRank);
      for (let rank = baseRank + 1; rank <= slots.length; rank += 1) {
        pushOption(rank, baseRank);
      }
    } else {
      for (let rank = baseRank; rank <= slots.length; rank += 1) pushOption(rank, rank);
    }
    return options;
  }

  const caster = casterInfo(context.classData);
  if (caster.progression === "none" || caster.progression === "focus") return [];
  const wizardCurriculum = wizardHasCurriculum(
    draft,
    context.classData,
    selectedClassGrants(draft, context.classData, context.deity).spells
  );
  const ordinary = ordinarySpellSlotsFor(
    level,
    caster.progression,
    context.classData?.name,
    wizardCurriculum
  );
  if (!ordinary) return [];
  const apparition = animistApparitionInfo(draft, context);
  const maxRank = Math.max(ordinary.length, apparition?.slots.length ?? 0);
  if (spell.rank > maxRank) return [];

  const preparedCaster = isPreparedCasterClass(context.classData?.name);
  const font = divineFontInfo(level, context.classData?.name);
  const fontSlots = font?.slots ?? 0;
  const fontUsed = clampInt(draft.spells.divineFontUsed, 0, fontSlots);
  const fontRemaining = Math.max(0, fontSlots - fontUsed);

  if (preparedCaster) {
    const entries = preparedEntries(draft, {
      spells: context.spells,
      deity: context.deity,
      classData: context.classData,
    }).filter(
      (entry) => entry.id === spell.id && entry.rank >= spell.rank && entry.rank <= ordinary.length
    );

    const copiesByRank = new Map<number, { font: number; ordinary: number }>();
    for (const entry of entries) {
      const copies = copiesByRank.get(entry.rank) ?? { font: 0, ordinary: 0 };
      if (entry.font) copies.font += 1;
      else copies.ordinary += 1;
      copiesByRank.set(entry.rank, copies);
    }

    const options: SpellCastOption[] = [];
    for (const [rank, copies] of [...copiesByRank.entries()].sort((a, b) => a[0] - b[0])) {
      const slotCount = ordinary[rank - 1] ?? 0;
      const slotUsed = clampInt(draft.spells.slotsUsed[String(rank)], 0, slotCount);
      if (copies.font > 0) {
        const spent = clampInt(draft.spells.fontUsed[spell.id], 0, copies.font);
        const remaining = Math.max(0, Math.min(fontRemaining, copies.font - spent));
        if (remaining > 0 || copies.ordinary === 0) {
          options.push({
            rank,
            resource: "font",
            remaining,
            label: "Divine font",
          });
        }
      }
      if (copies.ordinary > 0) {
        const spent = clampInt(
          draft.spells.preparedUsed[preparedUsedKey(rank, spell.id)],
          0,
          copies.ordinary
        );
        options.push({
          rank,
          resource: "slot",
          remaining: Math.max(0, Math.min(slotCount - slotUsed, copies.ordinary - spent)),
          label: `Rank ${rank} slot`,
        });
      }
    }

    const studious = studiousSlotInfoFor(draft, context.classData);
    if (studious && draft.spells.studiousPrepared.includes(spell.id)) {
      const copies = draft.spells.studiousPrepared.filter((id) => id === spell.id).length;
      const spent = clampInt(draft.spells.studiousUsed[spell.id], 0, copies);
      const totalUsed = Object.values(draft.spells.studiousUsed).reduce(
        (total, value) => total + Math.max(0, Math.round(Number(value) || 0)),
        0
      );
      options.push({
        rank: studious.rank,
        resource: "studious",
        remaining: Math.max(0, Math.min(studious.count - totalUsed, copies - spent)),
        label: "Studious slot",
      });
    }

    if (apparition?.repertoire.some((entry) => entry.spell.id === spell.id)) {
      for (let rank = spell.rank; rank <= apparition.slots.length; rank += 1) {
        const slotCount = apparition.slots[rank - 1] ?? 0;
        if (slotCount <= 0) continue;
        const used = clampInt(draft.spells.apparitionUsed[String(rank)], 0, slotCount);
        options.push({
          rank,
          resource: "apparition",
          remaining: Math.max(0, slotCount - used),
          label: "Apparition slot",
        });
      }
    }

    return options.sort(
      (a, b) =>
        Number(spellCastOptionAvailable(b)) - Number(spellCastOptionAvailable(a)) ||
        (a.resource === "font" ? 0 : 1) - (b.resource === "font" ? 0 : 1) ||
        a.rank - b.rank
    );
  }

  // A spontaneous caster can cast a spell at each rank where they learned it.
  // Signature spells can be freely heightened to any available slot rank. A
  // non-signature spell can also use a higher-rank slot without heightening,
  // casting at a lower rank they know.
  const signature = new Set(draft.spells.signature ?? []);
  const learnedRanks = knownSpellRanks(draft, spell);
  const learned = new Set(learnedRanks);
  const options: SpellCastOption[] = [];
  const seen = new Set<string>();
  const pushOption = (rank: number, castRank: number) => {
    const key = `${rank}:${castRank}`;
    if (seen.has(key)) return;
    seen.add(key);
    const slotCount = ordinary[rank - 1] ?? 0;
    const used = clampInt(draft.spells.slotsUsed[String(rank)], 0, slotCount);
    options.push({
      rank,
      ...(castRank !== rank ? { castRank } : {}),
      resource: "slot",
      remaining: Math.max(0, slotCount - used),
      label:
        castRank === rank ? `Rank ${rank} slot` : `Rank ${rank} slot (cast at rank ${castRank})`,
    });
  };

  for (const rank of learnedRanks) {
    if (rank <= maxRank) pushOption(rank, rank);
  }
  if (signature.has(spell.id) && learnedRanks.length) {
    // A signature spell learned above its minimum rank can also be cast at
    // every lower rank down to the spell's printed minimum.
    for (let rank = Math.max(1, spell.rank); rank <= maxRank; rank += 1) {
      pushOption(rank, rank);
    }
  } else {
    for (const castRank of learnedRanks) {
      for (let rank = castRank + 1; rank <= maxRank; rank += 1) {
        // A directly known higher rank is always the better option.
        if (learned.has(rank)) continue;
        if ((ordinary[rank - 1] ?? 0) <= 0) continue;
        pushOption(rank, castRank);
      }
    }
  }

  return options.sort((a, b) => a.rank - b.rank || (a.castRank ?? a.rank) - (b.castRank ?? b.rank));
}

/**
 * Record the resource spent by one cast so Restore can undo that exact cast
 * instead of refunding an unrelated spell's slot. Cantrips are free and are
 * deliberately not logged.
 */
function withCastRecord(
  draft: CharacterDraft,
  spell: Spell,
  option: SpellCastOption
): CharacterDraft {
  if (option.resource === "cantrip") return draft;
  const record: SpellCastRecord = {
    spellId: spell.id,
    resource: option.resource,
    rank: option.rank,
    castRank: option.castRank ?? option.rank,
  };
  return {
    ...draft,
    spells: {
      ...draft.spells,
      castLog: [...(draft.spells.castLog ?? []), record].slice(-200),
    },
  };
}

function lastCastIndex(draft: CharacterDraft, spellId: string, choice: SpellCastChoice): number {
  const log = draft.spells.castLog ?? [];
  for (let index = log.length - 1; index >= 0; index -= 1) {
    const entry = log[index]!;
    if (entry.spellId !== spellId) continue;
    if (
      entry.resource === choice.resource &&
      entry.rank === choice.rank &&
      entry.castRank === (choice.castRank ?? choice.rank)
    ) {
      return index;
    }
  }
  return -1;
}

export function castSpell(
  draft: CharacterDraft,
  spell: Spell,
  context: CharacterContext,
  choice: SpellCastChoice,
  opts: {
    focus?: boolean;
    focusPointsMax?: number;
    innate?: boolean;
    innateRemaining?: number | null;
    multiclass?: boolean;
    multiclassCasting?: "prepared" | "spontaneous";
    multiclassSlots?: number[];
    multiclassSlotsUsed?: Record<string, number>;
  } = {}
): SpellCastResult | null {
  const option = spellCastOptions(spell, draft, context, opts).find(
    (entry) =>
      entry.rank === choice.rank &&
      entry.resource === choice.resource &&
      (entry.castRank ?? entry.rank) === (choice.castRank ?? choice.rank)
  );
  if (!spellCastOptionAvailable(option) || !option) return null;

  if (option.resource === "cantrip") return { draft, option };

  if (option.resource === "amp") {
    const max = clampInt(opts.focusPointsMax ?? 0, 0, 3);
    const current = clampInt(draft.play.focusPoints, 0, max);
    if (current < 1) return null;
    return {
      draft: withCastRecord(
        {
          ...draft,
          play: {
            ...draft.play,
            focusPoints: current - 1,
            focusSpentSinceRefocus: focusSpentSinceRefocus(draft) + 1,
          },
        },
        spell,
        option
      ),
      option: { ...option, remaining: current - 1 },
    };
  }

  if (option.resource === "innate") {
    if (option.remaining !== null && option.remaining <= 0) return null;
    const next = option.remaining === null ? draft : consumeInnateUse(draft, spell.id);
    return {
      draft: withCastRecord(next, spell, option),
      option: {
        ...option,
        remaining: option.remaining === null ? null : Math.max(0, option.remaining - 1),
      },
    };
  }

  if (option.resource === "focus") {
    const max = clampInt(opts.focusPointsMax ?? 0, 0, 3);
    const current = clampInt(draft.play.focusPoints, 0, max);
    if (current < 1) return null;
    return {
      draft: withCastRecord(
        {
          ...draft,
          play: {
            ...draft.play,
            focusPoints: current - 1,
            focusSpentSinceRefocus: focusSpentSinceRefocus(draft) + 1,
          },
        },
        spell,
        option
      ),
      option: { ...option, remaining: current - 1 },
    };
  }

  if (option.resource === "font") {
    const font = divineFontInfo(draft.level, context.classData?.name);
    if (!font) return null;
    const used = clampInt(draft.spells.divineFontUsed, 0, font.slots);
    if (used >= font.slots) return null;
    const copies = preparedEntries(draft, {
      spells: context.spells,
      deity: context.deity,
      classData: context.classData,
    }).filter((entry) => entry.id === spell.id && entry.font && entry.rank === option.rank).length;
    const spent = clampInt(draft.spells.fontUsed[spell.id], 0, copies);
    if (spent >= copies) return null;
    return {
      draft: withCastRecord(
        {
          ...draft,
          spells: {
            ...draft.spells,
            divineFontUsed: used + 1,
            fontUsed: { ...draft.spells.fontUsed, [spell.id]: spent + 1 },
          },
        },
        spell,
        option
      ),
      option: {
        ...option,
        remaining: Math.max(0, Math.min(font.slots - used - 1, copies - spent - 1)),
      },
    };
  }

  if (option.resource === "studious") {
    const studious = studiousSlotInfoFor(draft, context.classData);
    if (!studious) return null;
    const copies = draft.spells.studiousPrepared.filter((id) => id === spell.id).length;
    if (copies < 1) return null;
    const spent = clampInt(draft.spells.studiousUsed[spell.id], 0, copies);
    const totalUsed = Object.values(draft.spells.studiousUsed).reduce(
      (total, value) => total + Math.max(0, Math.round(Number(value) || 0)),
      0
    );
    if (spent >= copies || totalUsed >= studious.count) return null;
    return {
      draft: withCastRecord(
        {
          ...draft,
          spells: {
            ...draft.spells,
            studiousUsed: { ...draft.spells.studiousUsed, [spell.id]: spent + 1 },
          },
        },
        spell,
        option
      ),
      option: {
        ...option,
        remaining: Math.max(0, Math.min(studious.count - totalUsed - 1, copies - spent - 1)),
      },
    };
  }

  if (option.resource === "apparition") {
    const slots = animistApparitionInfo(draft, context)?.slots ?? [];
    const slotCount = slots[option.rank - 1] ?? 0;
    const key = String(option.rank);
    const used = clampInt(draft.spells.apparitionUsed[key], 0, slotCount);
    if (slotCount <= 0 || used >= slotCount) return null;
    return {
      draft: withCastRecord(
        {
          ...draft,
          spells: {
            ...draft.spells,
            apparitionUsed: { ...draft.spells.apparitionUsed, [key]: used + 1 },
          },
        },
        spell,
        option
      ),
      option: { ...option, remaining: Math.max(0, slotCount - used - 1) },
    };
  }

  if (option.resource === "multiclass") {
    const key = String(option.rank);
    const used = clampInt(draft.spells.multiclassSlotsUsed[key], 0, 99);
    if (option.remaining !== null && option.remaining <= 0) return null;
    return {
      draft: withCastRecord(
        {
          ...draft,
          spells: {
            ...draft.spells,
            multiclassSlotsUsed: { ...draft.spells.multiclassSlotsUsed, [key]: used + 1 },
          },
        },
        spell,
        option
      ),
      option: { ...option, remaining: Math.max(0, (option.remaining ?? 0) - 1) },
    };
  }

  const key = String(option.rank);
  const used = Math.max(0, Math.round(Number(draft.spells.slotsUsed[key]) || 0));
  if (option.remaining !== null && option.remaining <= 0) return null;
  const spells: CharacterDraft["spells"] = {
    ...draft.spells,
    slotsUsed: { ...draft.spells.slotsUsed, [key]: used + 1 },
  };
  if (isPreparedCasterClass(context.classData?.name)) {
    const copies = preparedEntries(draft, {
      spells: context.spells,
      deity: context.deity,
      classData: context.classData,
    }).filter((entry) => entry.id === spell.id && !entry.font && entry.rank === option.rank).length;
    if (copies > 0) {
      const copyKey = preparedUsedKey(option.rank, spell.id);
      const spent = clampInt(draft.spells.preparedUsed[copyKey], 0, copies);
      if (spent >= copies) return null;
      spells.preparedUsed = { ...draft.spells.preparedUsed, [copyKey]: spent + 1 };
    }
  }
  return {
    draft: withCastRecord({ ...draft, spells }, spell, option),
    option: { ...option, remaining: Math.max(0, (option.remaining ?? 0) - 1) },
  };
}

/**
 * Whether a previous cast of this spell can be undone. The cast log records
 * the exact resource, slot rank, and cast rank, so Restore never refunds a
 * different spell's slot.
 */
export function canRestoreSpellUse(
  draft: CharacterDraft,
  spell: Spell,
  choice: SpellCastChoice,
  _opts: { focusPointsMax?: number } = {}
): boolean {
  if (choice.resource === "cantrip") return false;
  return lastCastIndex(draft, spell.id, choice) >= 0;
}

/**
 * Undo the most recent cast of this spell, lowering exactly the counters that
 * `castSpell` raised. Returns null when there is no recorded cast to restore.
 */
export function restoreSpellUse(
  draft: CharacterDraft,
  spell: Spell,
  context: CharacterContext,
  choice: SpellCastChoice,
  opts: { focusPointsMax?: number } = {}
): CharacterDraft | null {
  const log = draft.spells.castLog ?? [];
  const index = lastCastIndex(draft, spell.id, choice);
  if (index < 0) return null;
  const entry = log[index]!;
  const castLog = log.filter((_, entryIndex) => entryIndex !== index);
  const baseSpells: CharacterDraft["spells"] = { ...draft.spells, castLog };

  if (entry.resource === "innate") {
    const used = Math.max(0, Math.round(Number(draft.spells.innateUsed[spell.id]) || 0));
    return {
      ...draft,
      spells: {
        ...baseSpells,
        innateUsed: { ...draft.spells.innateUsed, [spell.id]: Math.max(0, used - 1) },
      },
    };
  }

  if (entry.resource === "focus" || entry.resource === "amp") {
    const max = clampInt(opts.focusPointsMax ?? 3, 0, 3);
    const current = clampInt(draft.play.focusPoints, 0, max);
    return {
      ...draft,
      play: {
        ...draft.play,
        focusPoints: Math.min(max, current + 1),
        focusSpentSinceRefocus: Math.max(0, focusSpentSinceRefocus(draft) - 1),
      },
      spells: baseSpells,
    };
  }

  if (entry.resource === "font") {
    const used = Math.max(0, Math.round(Number(draft.spells.divineFontUsed) || 0));
    const spellUsed = Math.max(0, Math.round(Number(draft.spells.fontUsed[spell.id]) || 0));
    return {
      ...draft,
      spells: {
        ...baseSpells,
        divineFontUsed: Math.max(0, used - 1),
        fontUsed: { ...draft.spells.fontUsed, [spell.id]: Math.max(0, spellUsed - 1) },
      },
    };
  }

  if (entry.resource === "studious") {
    const used = Math.max(0, Math.round(Number(draft.spells.studiousUsed[spell.id]) || 0));
    return {
      ...draft,
      spells: {
        ...baseSpells,
        studiousUsed: { ...draft.spells.studiousUsed, [spell.id]: Math.max(0, used - 1) },
      },
    };
  }

  if (entry.resource === "apparition") {
    const key = String(entry.rank);
    const used = Math.max(0, Math.round(Number(draft.spells.apparitionUsed[key]) || 0));
    return {
      ...draft,
      spells: {
        ...baseSpells,
        apparitionUsed: { ...draft.spells.apparitionUsed, [key]: Math.max(0, used - 1) },
      },
    };
  }

  if (entry.resource === "multiclass") {
    const key = String(entry.rank);
    const used = Math.max(0, Math.round(Number(draft.spells.multiclassSlotsUsed[key]) || 0));
    return {
      ...draft,
      spells: {
        ...baseSpells,
        multiclassSlotsUsed: {
          ...draft.spells.multiclassSlotsUsed,
          [key]: Math.max(0, used - 1),
        },
      },
    };
  }

  const key = String(entry.rank);
  const used = Math.max(0, Math.round(Number(draft.spells.slotsUsed[key]) || 0));
  const spells: CharacterDraft["spells"] = {
    ...baseSpells,
    slotsUsed: { ...draft.spells.slotsUsed, [key]: Math.max(0, used - 1) },
  };
  if (isPreparedCasterClass(context.classData?.name)) {
    const copyKey = preparedUsedKey(entry.rank, spell.id);
    const spent = Math.max(0, Math.round(Number(draft.spells.preparedUsed[copyKey]) || 0));
    spells.preparedUsed = {
      ...draft.spells.preparedUsed,
      [copyKey]: Math.max(0, spent - 1),
    };
  }
  return { ...draft, spells };
}

function removeLastCast(
  draft: CharacterDraft,
  match: (entry: SpellCastRecord) => boolean
): { draft: CharacterDraft; entry: SpellCastRecord | null } {
  const log = draft.spells.castLog ?? [];
  let index = -1;
  for (let cursor = log.length - 1; cursor >= 0; cursor -= 1) {
    if (match(log[cursor]!)) {
      index = cursor;
      break;
    }
  }
  if (index < 0) return { draft, entry: null };
  return {
    draft: {
      ...draft,
      spells: {
        ...draft.spells,
        castLog: log.filter((_, entryIndex) => entryIndex !== index),
      },
    },
    entry: log[index]!,
  };
}

/**
 * Set a slot-pip counter while keeping the cast ledger consistent. Lowering a
 * pip undoes the most recent matching cast, including its prepared copy.
 */
export function setSlotPipsUsed(
  draft: CharacterDraft,
  rank: number,
  targetUsed: number
): CharacterDraft {
  const key = String(rank);
  const current = Math.max(0, Math.round(Number(draft.spells.slotsUsed[key]) || 0));
  const target = Math.max(0, Math.round(targetUsed));
  let next = draft;
  for (let count = current; count > target; count -= 1) {
    const removed = removeLastCast(
      next,
      (entry) => entry.resource === "slot" && entry.rank === rank
    );
    next = removed.draft;
    const spellId = removed.entry?.spellId;
    if (spellId) {
      const usageKey = preparedUsedKey(rank, spellId);
      const spent = Math.max(0, Math.round(Number(next.spells.preparedUsed[usageKey]) || 0));
      if (spent > 0) {
        next = {
          ...next,
          spells: {
            ...next.spells,
            preparedUsed: {
              ...next.spells.preparedUsed,
              [usageKey]: spent - 1,
            },
          },
        };
      }
    }
  }
  return {
    ...next,
    spells: {
      ...next.spells,
      slotsUsed: { ...next.spells.slotsUsed, [key]: target },
    },
  };
}

/** Set divine-font pips while undoing matching font casts from the ledger. */
export function setFontPipsUsed(draft: CharacterDraft, targetUsed: number): CharacterDraft {
  const current = Math.max(0, Math.round(Number(draft.spells.divineFontUsed) || 0));
  const target = Math.max(0, Math.round(targetUsed));
  let next = draft;
  for (let count = current; count > target; count -= 1) {
    const removed = removeLastCast(next, (entry) => entry.resource === "font");
    next = removed.draft;
    const spellId = removed.entry?.spellId;
    if (spellId) {
      const spent = Math.max(0, Math.round(Number(next.spells.fontUsed[spellId]) || 0));
      if (spent > 0) {
        next = {
          ...next,
          spells: {
            ...next.spells,
            fontUsed: { ...next.spells.fontUsed, [spellId]: spent - 1 },
          },
        };
      }
    }
  }
  return {
    ...next,
    spells: { ...next.spells, divineFontUsed: target },
  };
}

/** Set an animist apparition rank's pips while undoing matching casts. */
export function setApparitionPipsUsed(
  draft: CharacterDraft,
  rank: number,
  targetUsed: number
): CharacterDraft {
  const key = String(rank);
  const current = Math.max(0, Math.round(Number(draft.spells.apparitionUsed[key]) || 0));
  const target = Math.max(0, Math.round(targetUsed));
  let next = draft;
  for (let count = current; count > target; count -= 1) {
    next = removeLastCast(
      next,
      (entry) => entry.resource === "apparition" && entry.rank === rank
    ).draft;
  }
  return {
    ...next,
    spells: {
      ...next.spells,
      apparitionUsed: { ...next.spells.apparitionUsed, [key]: target },
    },
  };
}

export function resetSpellUses(
  draft: CharacterDraft,
  options: { focusPointsMax?: number } = {}
): CharacterDraft {
  const spells: CharacterDraft["spells"] = {
    ...draft.spells,
    slotsUsed: {},
    preparedUsed: {},
    fontUsed: {},
    divineFontUsed: 0,
    apparitionUsed: {},
    multiclassSlotsUsed: {},
    innateUsed: {},
    studiousUsed: {},
    castLog: [],
  };
  const withItems = resetItemUses({ ...draft, spells });
  if (typeof options.focusPointsMax !== "number" || !Number.isFinite(options.focusPointsMax)) {
    return withItems;
  }
  const focusMax = clampInt(options.focusPointsMax, 0, 3);
  if (focusMax === withItems.play.focusPoints && focusSpentSinceRefocus(withItems) === 0) {
    return withItems;
  }
  return {
    ...withItems,
    play: { ...withItems.play, focusPoints: focusMax, focusSpentSinceRefocus: 0 },
  };
}

function parseFormula(formula: string): { dice: number; sides: number; flat: number } | null {
  const match = formula.trim().match(SIMPLE_FORMULA);
  if (!match) return null;
  const dice = match[1] ? Number(match[1]) : 1;
  const sides = Number(match[2]);
  const flat = match[3] ? Number(match[3]) : 0;
  if (!Number.isFinite(dice) || !Number.isFinite(sides) || !Number.isFinite(flat)) return null;
  return { dice, sides, flat };
}

export function scaleSpellFormula(formula: string, steps: number): string | null {
  if (steps <= 0) return formula;
  const flat = formula.trim().match(FLAT_FORMULA);
  if (flat) return String(Number(flat[1]) * steps);
  const parsed = parseFormula(formula);
  if (!parsed) return null;
  const dice = parsed.dice * steps;
  const mod = parsed.flat * steps;
  const suffix = mod === 0 ? "" : mod > 0 ? `+${mod}` : `${mod}`;
  return `${dice}d${parsed.sides}${suffix}`;
}

export function addSpellFormulas(a: string, b: string): string {
  const left = parseFormula(a);
  const right = parseFormula(b);
  if (left && right && left.sides === right.sides) {
    const dice = left.dice + right.dice;
    const mod = left.flat + right.flat;
    const suffix = mod === 0 ? "" : mod > 0 ? `+${mod}` : `${mod}`;
    return `${dice}d${left.sides}${suffix}`;
  }
  const leftFlat = a.trim().match(FLAT_FORMULA);
  if (leftFlat && right) {
    const mod = Number(leftFlat[1]) + right.flat;
    const suffix = mod === 0 ? "" : mod > 0 ? `+${mod}` : `${mod}`;
    return `${right.dice}d${right.sides}${suffix}`;
  }
  const rightFlat = b.trim().match(FLAT_FORMULA);
  if (rightFlat && left) {
    const mod = left.flat + Number(rightFlat[1]);
    const suffix = mod === 0 ? "" : mod > 0 ? `+${mod}` : `${mod}`;
    return `${left.dice}d${left.sides}${suffix}`;
  }
  return `${a}+${b}`;
}

function heighteningReason(spell: Spell): SpellHeightenReason | null {
  if (!spell.damage?.length) return "no-base-damage";
  if (!spell.heightening) return "no-heightening";
  if (HEIGHTENING_CONFLICTS.has(spell.id)) return "data-conflict";
  if (spell.heightening.type === "fixed") return "fixed-heightening";
  if (spell.heightening.type !== "interval") return "prose-only";
  if (!spell.heightening.damage?.length) return "no-heightening";
  if (/[0-9]\s*(to|or)\s*[0-9]/i.test(spell.actions || "")) return "variable-actions";
  return null;
}

/**
 * Damage at a cast rank. Only structured interval heightening with a safe
 * action count is automated; everything else returns the base damage so the
 * table can apply the printed heightening manually.
 */
export function spellDamageAtRank(spell: Spell, castRank: number): SpellDamageAtRank {
  const baseRank = spell.rank <= 0 ? 1 : spell.rank;
  const rank = Math.max(baseRank, Math.min(10, Math.round(castRank) || baseRank));
  const baseParts = (spell.damage ?? []).filter(
    (part) => part.formula && part.formula.trim() !== "0"
  );
  const interval = Math.max(1, Math.round(spell.heightening?.interval ?? 1));
  const steps = Math.max(0, Math.floor((rank - baseRank) / interval));
  const areaDelta =
    steps > 0 && spell.heightening?.area && spell.heightening.area > 0
      ? spell.heightening.area * steps
      : null;

  if (!baseParts.length) {
    return {
      rank,
      baseRank,
      steps,
      parts: [],
      supported: false,
      reason: "no-base-damage",
      areaDelta,
    };
  }

  if (steps === 0) {
    return { rank, baseRank, steps, parts: baseParts, supported: true, areaDelta };
  }

  const reason = heighteningReason(spell);
  if (reason) {
    return { rank, baseRank, steps, parts: baseParts, supported: false, reason, areaDelta };
  }

  const extra = (spell.heightening?.damage ?? []).filter(
    (part) => part.formula && part.formula.trim() !== "0"
  );
  const parts = baseParts.map((part) => ({ ...part }));
  for (let index = 0; index < extra.length; index += 1) {
    const scaled = scaleSpellFormula(extra[index].formula, steps);
    if (!scaled) {
      return {
        rank,
        baseRank,
        steps,
        parts: baseParts,
        supported: false,
        reason: "unscalable-formula",
        areaDelta,
      };
    }
    const target = parts[index];
    if (target) {
      // Keep the base part's type: the ingester mislabels some secondary
      // heightening rows with the first part's type.
      target.formula = addSpellFormulas(target.formula, scaled);
    } else {
      parts.push({ ...extra[index], formula: scaled });
    }
  }

  return { rank, baseRank, steps, parts, supported: true, areaDelta };
}

const HEALING_SPELL_NAMES = new Set([
  "fated healing",
  "necromancer's generosity",
  "nature's bounty",
  "phoenix ward",
  "moth's supper",
]);

export function isHealingSpell(spell: Pick<Spell, "traits"> & { name?: string }): boolean {
  if (spell.traits.includes("healing")) return true;
  return Boolean(spell.name && HEALING_SPELL_NAMES.has(spell.name.trim().toLowerCase()));
}

const SPELL_ATTACK_ROLL = /\b(?:spell attacks?|attack rolls?|attack against)\b/i;
const MELEE_STRIKE = /\bmake (?:a |an )?melee strike\b/i;
const RANGED_STRIKE = /\bmake (?:a |an )?ranged strike\b/i;
const ANY_STRIKE = /\bmake (?:a |an )?strike\b/i;

export type SpellAttackMode = "spell" | "melee-strike" | "ranged-strike" | "strike" | null;

/**
 * PF2e puts the attack trait on any spell that involves an attack, including
 * weapon Strikes, maneuvers, and even a few rituals. Distinguish a real spell
 * attack roll from a weapon Strike so the sheet can offer the correct roll.
 * Save-only spells never attack; a handful of spells such as Disintegrate and
 * Chromatic Ray require both an attack roll and a save.
 */
export function spellAttackMode(
  spell: Pick<Spell, "traits" | "ritual" | "description" | "defense" | "damage">
): SpellAttackMode {
  if (spell.ritual) return null;
  if (!spell.traits.some((trait) => trait.toLowerCase() === "attack")) return null;
  const text = String(spell.description ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (SPELL_ATTACK_ROLL.test(text)) return "spell";
  if (MELEE_STRIKE.test(text)) return "melee-strike";
  if (RANGED_STRIKE.test(text)) return "ranged-strike";
  if (ANY_STRIKE.test(text)) return "strike";
  // Save-only spells and minion/utility spells can carry the attack trait in
  // the source data without using the caster's spell attack modifier.
  if (spell.defense?.save) return null;
  if (!spell.damage?.length) return null;
  // A few terse entries (such as Silver Spear) describe a damaging attack
  // without spelling out "spell attack roll"; trust the attack trait there.
  return "spell";
}

/** True when the spell calls for a spell attack roll (not a weapon Strike). */
export function spellRequiresAttackRoll(
  spell: Pick<Spell, "traits" | "ritual" | "description" | "defense" | "damage">
): boolean {
  return spellAttackMode(spell) === "spell";
}

export interface SpellRollPart {
  formula: string;
  type: string;
  /** Short button label. */
  label: string;
  /** Full chat/reveal label. */
  rollLabel: string;
  healing: boolean;
  persistent?: boolean;
  splash?: boolean;
}

/**
 * Rollable damage or healing for a spell at its cast rank. Action-count
 * variants (heal/harm/force barrage) take precedence over the base damage row.
 */
export function spellRollParts(
  spell: Spell,
  castRank: number,
  opts: { amped?: boolean } = {}
): SpellRollPart[] {
  const amp = opts.amped ? psiAmpDamageFor(spell.id) : null;
  if (amp) {
    const baseRank = Math.max(1, spell.rank);
    const rank = clampInt(castRank, baseRank, 10);
    const steps = Math.max(0, Math.floor((rank - baseRank) / Math.max(1, amp.interval)));
    let formula = amp.baseFormula;
    if (steps > 0) {
      const scaled = scaleSpellFormula(amp.stepFormula, steps);
      if (scaled) formula = addSpellFormulas(formula, scaled);
    }
    const parts: SpellRollPart[] = [
      {
        formula,
        type: amp.type,
        label: `${formula} ${amp.type} (amped)`,
        rollLabel: `${spell.name} amped damage (${amp.type})`,
        healing: false,
      },
    ];
    if (amp.secondType) {
      parts.push({
        formula,
        type: amp.secondType,
        label: `${formula} ${amp.secondType} (amped)`,
        rollLabel: `${spell.name} amped damage (${amp.secondType})`,
        healing: false,
      });
    }
    if (amp.splash) {
      const splash = 1 + steps * (amp.splashStep ?? 1);
      parts.push({
        formula: String(splash),
        type: amp.type,
        label: `${splash} ${amp.type} splash (amped)`,
        rollLabel: `${spell.name} amped splash (${amp.type})`,
        healing: false,
        splash: true,
      });
    }
    return parts;
  }
  const variants = spellActionVariants(spell, castRank);
  if (variants.length) {
    return variants.map((variant) => ({
      formula: variant.formula,
      type: variant.type,
      label: variant.label,
      rollLabel: variant.rollLabel,
      healing: variant.healing,
    }));
  }
  const scaled = spellDamageAtRank(spell, castRank);
  const healingSpell = isHealingSpell(spell);
  return scaled.parts.map((part) => {
    const formula = part.rankScaled ? String(scaled.rank) : part.formula;
    const healing = Boolean(part.healing) || (healingSpell && !part.persistent && !part.splash);
    const suffix = part.persistent
      ? " persistent"
      : part.splash
        ? " splash"
        : healing
          ? " healing"
          : "";
    const kind = part.persistent ? "persistent " : part.splash ? "splash " : "";
    return {
      formula,
      type: part.type,
      label: `${formula} ${part.type}${suffix}`,
      rollLabel: `${spell.name} ${kind}${healing ? "healing" : "damage"} (${part.type})`,
      healing,
      persistent: part.persistent,
      splash: part.splash,
    };
  });
}

export interface SpellActionVariant {
  actions: 1 | 2 | 3;
  formula: string;
  type: string;
  /** True when the spell restores HP to its primary target. */
  healing: boolean;
  /** Range or area for this action count. */
  note: string;
  /** Short table-facing explanation of the effect. */
  detail: string;
  label: string;
  rollLabel: string;
}

const ACTION_COUNTS: Array<1 | 2 | 3> = [1, 2, 3];

/**
 * Curated 1/2/3-action variants for spells whose printed effect changes with
 * the number of actions spent. Other variable-action spells stay manual.
 */
export function spellActionVariants(
  spell: Pick<Spell, "name" | "rank">,
  castRank: number
): SpellActionVariant[] {
  const name = spell.name.trim().toLowerCase();
  const baseRank = Math.max(1, Math.round(spell.rank) || 1);
  const rank = clampInt(castRank, baseRank, 10);

  if (name === "heal" || name === "harm") {
    const healing = name === "heal";
    const type = healing ? "vitality" : "void";
    const dice = `${rank}d8`;
    const extra = rank * 8;
    return ACTION_COUNTS.map((actions) => {
      const formula = actions === 2 ? `${dice}+${extra}` : dice;
      const note = actions === 1 ? "Touch" : actions === 2 ? "30 feet" : "30-ft emanation";
      const effect = healing
        ? `${formula} healing (or ${formula} vitality damage to undead)`
        : `${formula} void damage (or ${formula} healing to undead)`;
      return {
        actions,
        formula,
        type,
        healing,
        note,
        detail: healing
          ? `Heals living creatures; against undead this deals ${formula} vitality damage with a basic Fortitude save.`
          : `Deals ${formula} void damage to living creatures with a basic Fortitude save; heals undead for ${formula}.`,
        label: `${actions} action${actions === 1 ? "" : "s"}`,
        rollLabel: `${spell.name} · ${actions} action${actions === 1 ? "" : "s"} (${effect})`,
      };
    });
  }

  if (name === "heal animal" || name === "heal companion") {
    const die = name === "heal animal" ? "d8" : "d10";
    const dice = `${rank}${die}`;
    const bonus = rank * 8;
    return ([1, 2] as const).map((actions) => {
      const formula = actions === 2 ? `${dice}+${bonus}` : dice;
      return {
        actions,
        formula,
        type: "untyped",
        healing: true,
        note: actions === 2 ? "30 feet" : "Touch",
        detail:
          actions === 2
            ? `Restores ${formula} Hit Points at 30 feet.`
            : `Restores ${formula} Hit Points with a touch.`,
        label: `${actions} action${actions === 1 ? "" : "s"}`,
        rollLabel: `${spell.name} · ${actions} action${actions === 1 ? "" : "s"} (${formula} healing)`,
      };
    });
  }

  if (name === "lay on hands" || name === "touch of the void") {
    const healing = name === "lay on hands";
    const damageType = healing ? "vitality" : "void";
    const healFormula = String(6 * rank);
    const damageFormula = `${rank}d6`;
    return [
      {
        actions: 1,
        formula: healFormula,
        type: "untyped",
        healing: true,
        note: "Touch",
        detail: healing
          ? `Restores ${healFormula} Hit Points to a willing living creature.`
          : `Restores ${healFormula} Hit Points to a willing undead creature.`,
        label: "Heal",
        rollLabel: `${spell.name} (${healFormula} healing)`,
      },
      {
        actions: 1,
        formula: damageFormula,
        type: damageType,
        healing: false,
        note: "Touch",
        detail: healing
          ? `Deals ${damageFormula} vitality damage to an undead creature (basic Fortitude).`
          : `Deals ${damageFormula} void damage to a living creature (basic Fortitude).`,
        label: "Damage",
        rollLabel: `${spell.name} (${damageFormula} ${damageType} damage)`,
      },
    ];
  }

  if (name === "force barrage" || name === "magic missile") {
    const shardsPerAction = 1 + Math.floor((rank - 1) / 2);
    return ACTION_COUNTS.map((actions) => {
      const shards = shardsPerAction * actions;
      const formula = `${shards}d4+${shards}`;
      return {
        actions,
        formula,
        type: "force",
        healing: false,
        note: "120 feet",
        detail: `${shards} shard${shards === 1 ? "" : "s"}, each 1d4+1 force; automatically hits.`,
        label: `${actions} action${actions === 1 ? "" : "s"}`,
        rollLabel: `${spell.name} · ${actions} action${actions === 1 ? "" : "s"} (${formula} force, ${shards} shard${shards === 1 ? "" : "s"})`,
      };
    });
  }

  return [];
}

/** The default action count when opening the cast dialog. */
export function defaultSpellActions(spell: Pick<Spell, "name">): 1 | 2 | 3 {
  const name = spell.name.trim().toLowerCase();
  return name === "heal" || name === "harm" ? 2 : 1;
}

export function spellActionVariant(
  spell: Pick<Spell, "name" | "rank">,
  castRank: number,
  actions: number
): SpellActionVariant | null {
  return (
    spellActionVariants(spell, castRank).find((variant) => variant.actions === actions) ?? null
  );
}

export function spellHeighteningNotes(spell: Spell): string[] {
  const text = spell.description
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const matches = text.match(/Heightened[^.]*\./gi) ?? [];
  return matches.map((entry) => entry.trim()).slice(0, 3);
}

export function spellHeighteningHint(spell: Spell, castRank: number): string | null {
  const result = spellDamageAtRank(spell, castRank);
  if (result.supported && result.steps > 0) {
    return `Heightened to rank ${result.rank}.`;
  }
  if (result.supported) return null;
  switch (result.reason) {
    case "variable-actions":
      return "Action-count variants and heightening are manual; showing the base effect.";
    case "fixed-heightening":
      return "Fixed-rank heightening is manual; showing the base effect.";
    case "data-conflict":
      return "Printed heightening conflicts with the generated data; apply it manually.";
    case "no-heightening":
      return "No structured heightening is available; apply any printed heightening manually.";
    case "prose-only":
      return "Heightening is prose-only; apply it manually.";
    case "unscalable-formula":
      return "This heightening formula is not supported; apply it manually.";
    default:
      return null;
  }
}
