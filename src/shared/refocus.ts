import { conditionBaseName, conditionNameWithoutValue, conditionNumericValue } from "./tokens";
import type { CharacterCondition, CharacterDraft, DerivedCharacter } from "./types";

/** PF2e Refocus is a 10-minute exploration activity. */
export const REFOCUS_MINUTES = 10;
export const REFOCUS_BASE_POINTS = 1;
export const REFOCUS_MAX_FOCUS = 3;

export type RefocusFailure =
  "dead" | "incapacitated" | "no-focus-pool" | "full" | "thrall-unavailable";

export type RefocusBonusSource = "crimson-oath-devotion" | "conflux-wellspring" | "grave-spells";

export interface RefocusOptions {
  /** Necromancer Grave Spells: destroy a thrall when you begin Refocusing. */
  destroyThrall?: boolean;
}

export interface RefocusResult {
  ok: boolean;
  reason: RefocusFailure | null;
  /** The updated draft; the input draft is never mutated. */
  draft: CharacterDraft;
  focusBefore: number;
  focusAfter: number;
  focusMax: number;
  restored: number;
  fullRefill: string | null;
  bonusSource: RefocusBonusSource | null;
  curseboundBefore: number;
  curseboundAfter: number;
  curseboundReduced: boolean;
  thrallDestroyed: boolean;
  spentSinceLastRefocus: number;
  notes: string[];
}

/**
 * Feats that completely refill the focus pool whenever the character Refocuses.
 * The compendium stores prose rather than rule elements, so these are the
 * curated feat names whose Refocus clause is handled by the action.
 */
const FULL_REFILL_FEATS: Record<string, string> = {
  "amp focus": "Amp Focus",
  "bloodline focus": "Bloodline Focus",
  "bonded focus": "Bonded Focus",
  "conflux focus": "Conflux Focus",
  "devoted focus": "Devoted Focus",
  "domain focus": "Domain Focus",
  "grave focus": "Grave Focus",
  "hex focus": "Hex Focus",
  "inspirational focus": "Inspirational Focus",
  "link focus": "Link Focus",
  "meditative focus": "Meditative Focus",
  "primal focus": "Primal Focus",
  "revelation's focus": "Revelation's Focus",
  "warden's focus": "Warden's Focus",
};

const GRAVE_SPELLS_FEATURE_ID = "cf:oa47wZGEpPlVwPVz";
const ORACULAR_CURSE_FEATURE_ID = "cf:ibX2EhKkyUtbOHLj";

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ");
}

function featNames(derived: Pick<DerivedCharacter, "selectedFeats" | "grantedFeats">): string[] {
  return [...derived.selectedFeats, ...derived.grantedFeats].map((feat) =>
    normalizeName(feat.name)
  );
}

function hasFeat(
  derived: Pick<DerivedCharacter, "selectedFeats" | "grantedFeats">,
  name: string
): boolean {
  const wanted = normalizeName(name);
  return featNames(derived).includes(wanted);
}

export function fullRefocusFeat(
  derived: Pick<DerivedCharacter, "selectedFeats" | "grantedFeats">
): string | null {
  for (const name of featNames(derived)) {
    const label = FULL_REFILL_FEATS[name];
    if (label) return label;
  }
  return null;
}

export function hasGraveSpells(derived: Pick<DerivedCharacter, "features">): boolean {
  return derived.features.some(
    (feature) =>
      feature.id === GRAVE_SPELLS_FEATURE_ID || normalizeName(feature.name) === "grave spells"
  );
}

export function isOracle(derived: Pick<DerivedCharacter, "features">): boolean {
  return derived.features.some(
    (feature) =>
      feature.id === ORACULAR_CURSE_FEATURE_ID || normalizeName(feature.name) === "oracular curse"
  );
}

/** Focus Points spent since the last Refocus (normalized, never negative). */
export function focusSpentSinceRefocus(draft: Pick<CharacterDraft, "play">): number {
  const value = draft.play.focusSpentSinceRefocus;
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(999, Math.floor(value)))
    : 0;
}

/** Record a manual focus-pip change; spending points still counts toward refocus feats. */
export function setFocusPoints(draft: CharacterDraft, targetFocus: number): CharacterDraft {
  const current = Math.max(0, Math.min(REFOCUS_MAX_FOCUS, Math.floor(draft.play.focusPoints || 0)));
  const next = Math.max(
    0,
    Math.min(REFOCUS_MAX_FOCUS, Math.floor(Number.isFinite(targetFocus) ? targetFocus : current))
  );
  if (next === current) return draft;
  const spent = focusSpentSinceRefocus(draft) + Math.max(0, current - next);
  return {
    ...draft,
    play: {
      ...draft.play,
      focusPoints: next,
      focusSpentSinceRefocus: spent,
    },
  };
}

function isIncapacitated(draft: CharacterDraft): boolean {
  const hp = draft.play.hp;
  if (typeof hp === "number" && Number.isFinite(hp) && hp <= 0) return true;
  return draft.play.conditions.some((condition) =>
    ["dying", "unconscious"].includes(conditionBaseName(condition.name))
  );
}

function curseboundState(conditions: CharacterCondition[]): { index: number; value: number } {
  const index = conditions.findIndex(
    (condition) => conditionBaseName(condition.name) === "cursebound"
  );
  if (index < 0) return { index: -1, value: 0 };
  const value = Math.max(1, conditionNumericValue(conditions[index]!) ?? 1);
  return { index, value };
}

function reduceCursebound(
  conditions: CharacterCondition[],
  index: number,
  before: number
): CharacterCondition[] {
  const after = Math.max(0, before - 1);
  if (after <= 0) return conditions.filter((_, entryIndex) => entryIndex !== index);
  return conditions.map((condition, entryIndex) =>
    entryIndex === index
      ? {
          ...condition,
          name: conditionNameWithoutValue(condition.name),
          value: after,
        }
      : condition
  );
}

/**
 * Apply one PF2e Refocus activity (10 minutes out of combat).
 *
 * - Requires a focus pool; restores 1 Focus Point, capped at the pool maximum.
 * - Focus feats that say "Whenever you Refocus, completely refill your focus
 *   pool" refill the pool to its maximum instead.
 * - Crimson Oath Devotion and Conflux Wellspring restore 2 or 3 points after
 *   spending at least 2 or 3 Focus Points since the last Refocus.
 * - Necromancer Grave Spells can destroy a thrall at the start to restore 2.
 * - An oracle's Oracular Curse reduces Cursebound by 1 whenever they Refocus,
 *   even if their focus pool is already full.
 */
export function applyRefocus(
  draft: CharacterDraft,
  derived: Pick<DerivedCharacter, "focusPointsMax" | "selectedFeats" | "grantedFeats" | "features">,
  options: RefocusOptions = {}
): RefocusResult {
  const focusMax = Math.max(
    0,
    Math.min(REFOCUS_MAX_FOCUS, Math.round(Number(derived.focusPointsMax) || 0))
  );
  const focusBefore = Math.max(0, Math.min(focusMax, Math.round(draft.play.focusPoints || 0)));
  const spentSinceLastRefocus = focusSpentSinceRefocus(draft);
  const fullRefill = fullRefocusFeat(derived);
  const oracle = isOracle(derived);
  const curse = curseboundState(draft.play.conditions);
  const curseboundBefore = oracle ? curse.value : 0;
  const graveSpells = hasGraveSpells(derived);
  const destroyThrall = options.destroyThrall === true;
  const failure = (reason: RefocusFailure, extra: Partial<RefocusResult> = {}): RefocusResult => ({
    ok: false,
    reason,
    draft,
    focusBefore,
    focusAfter: focusBefore,
    focusMax,
    restored: 0,
    fullRefill,
    bonusSource: null,
    curseboundBefore,
    curseboundAfter: curseboundBefore,
    curseboundReduced: false,
    thrallDestroyed: false,
    spentSinceLastRefocus,
    notes: [],
    ...extra,
  });

  if (draft.play.conditions.some((condition) => conditionBaseName(condition.name) === "dead")) {
    return failure("dead");
  }
  if (isIncapacitated(draft)) return failure("incapacitated");
  if (focusMax < 1) return failure("no-focus-pool");
  if (destroyThrall && !graveSpells) return failure("thrall-unavailable");

  let plannedGain = REFOCUS_BASE_POINTS;
  let bonusSource: RefocusBonusSource | null = null;
  const notes: string[] = [];

  if (fullRefill) {
    plannedGain = focusMax - focusBefore;
  } else {
    if (hasFeat(derived, "Crimson Oath Devotion") && spentSinceLastRefocus >= 2) {
      plannedGain = Math.max(plannedGain, 2);
      bonusSource = "crimson-oath-devotion";
    }
    if (hasFeat(derived, "Conflux Wellspring") && spentSinceLastRefocus >= 3) {
      plannedGain = Math.max(plannedGain, 3);
      bonusSource = "conflux-wellspring";
    }
    if (destroyThrall) {
      plannedGain = Math.max(plannedGain, 2);
      if (!bonusSource) bonusSource = "grave-spells";
    }
  }

  const focusAfter = Math.min(focusMax, focusBefore + Math.max(0, plannedGain));
  const restored = focusAfter - focusBefore;
  const curseboundAfter = oracle ? Math.max(0, curseboundBefore - 1) : curseboundBefore;
  const curseboundReduced = oracle && curseboundBefore > 0;
  const thrallDestroyed = !fullRefill && destroyThrall && restored > 0;

  if (restored <= 0 && !curseboundReduced) return failure("full");

  const nextConditions = curseboundReduced
    ? reduceCursebound(draft.play.conditions, curse.index, curseboundBefore)
    : draft.play.conditions;

  if (restored > 0) {
    notes.push(
      `Restored ${restored} Focus Point${restored === 1 ? "" : "s"} (${focusBefore} → ${focusAfter}).`
    );
    if (fullRefill) {
      notes.push(
        fullRefill === "Bonded Focus"
          ? "Bonded Focus refills your focus pool completely while you have your bonded item in your possession."
          : `${fullRefill} refills your focus pool completely.`
      );
    } else if (bonusSource === "crimson-oath-devotion") {
      notes.push(
        "Crimson Oath Devotion: recovered 2 Focus Points after spending at least 2 since your last Refocus."
      );
    } else if (bonusSource === "conflux-wellspring") {
      notes.push(
        "Conflux Wellspring: recovered 3 Focus Points after spending at least 3 since your last Refocus."
      );
    } else if (bonusSource === "grave-spells") {
      notes.push("Grave Spells: destroyed a thrall to regain 2 Focus Points.");
    }
    if (thrallDestroyed && bonusSource !== "grave-spells") {
      notes.push("Grave Spells: destroyed a thrall when you began Refocusing.");
    }
  }
  if (curseboundReduced) {
    notes.push(
      curseboundAfter > 0
        ? `Cursebound reduced from ${curseboundBefore} to ${curseboundAfter}.`
        : "Cursebound removed."
    );
  }

  return {
    ok: true,
    reason: null,
    draft: {
      ...draft,
      play: {
        ...draft.play,
        focusPoints: focusAfter,
        focusSpentSinceRefocus: 0,
        conditions: nextConditions,
      },
    },
    focusBefore,
    focusAfter,
    focusMax,
    restored,
    fullRefill,
    bonusSource,
    curseboundBefore,
    curseboundAfter,
    curseboundReduced,
    thrallDestroyed,
    spentSinceLastRefocus,
    notes,
  };
}
