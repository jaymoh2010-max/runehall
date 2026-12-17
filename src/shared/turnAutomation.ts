import { applyDyingRecovery, applyHpEditToDraft, recoveryDcForDraft } from "./damage";
import {
  characterHasRegenerationSuppressed,
  characterRegenerationActive,
  characterTurnHealingParts,
  clearRegenerationSuppression,
  normalizeDamageType,
  normalizeDamageTypeList,
} from "./characterTurnEffects";
import { rollFormula, validateFormula } from "./dice";
import type {
  CharacterDraft,
  PersistentDamageInstance,
  RollResult,
  TokenTurnEffects,
} from "./types";

export type TurnAutomationRng = () => number;

export interface TurnAutomationOptions {
  rng?: TurnAutomationRng;
  labelPrefix?: string;
  /** Pause before a recovery check when the character can use Heroic Recovery. */
  deferRecoveryChoice?: boolean;
}

export interface StartOfTurnResult {
  draft: CharacterDraft;
  changed: boolean;
  dyingBefore: number;
  recovery: RollResult | null;
  heroicRecoveryAvailable: boolean;
  /** Set when the caller must ask the player to choose before rolling. */
  pendingRecovery: { recoveryDc: number; heroPoints: number } | null;
  /** HP regained from fast healing and regeneration at the start of the turn. */
  healing: number;
  notes: string[];
  ended: boolean;
  dead: boolean;
}

export interface EndOfTurnRoll {
  instance: PersistentDamageInstance;
  damage: RollResult;
  flatCheck: RollResult | null;
  ended: boolean;
  /** Damage after immunities, weaknesses, and resistances have been applied. */
  appliedDamage: number;
}

export interface TokenTurnAutomationOptions extends TurnAutomationOptions {
  /** Apply monster IWR to each persistent damage roll. */
  adjustDamage?: (amount: number, damageType: string) => { amount: number; notes: string[] };
}

export interface EndOfTurnResult {
  draft: CharacterDraft;
  changed: boolean;
  totalDamage: number;
  rolls: EndOfTurnRoll[];
  notes: string[];
  dead: boolean;
}

export interface TokenEndOfTurnResult {
  changed: boolean;
  totalDamage: number;
  rolls: EndOfTurnRoll[];
  remaining: PersistentDamageInstance[];
  notes: string[];
}

function normalizedConditionName(value: string): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-")
    .replace(/\s+/g, " ");
}

function conditionValue(conditions: CharacterDraft["play"]["conditions"], name: string): number {
  const wanted = normalizedConditionName(name);
  for (const condition of conditions) {
    const raw = String(condition.name ?? "").trim();
    const trailing = raw.match(/^(.*?)\s+(\d+)$/);
    const base = normalizedConditionName(trailing?.[1] ?? raw);
    if (base !== wanted) continue;
    const value = trailing ? Number(trailing[2]) : Number(condition.value ?? 1);
    return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 1;
  }
  return 0;
}

export function dyingValue(draft: CharacterDraft): number {
  return conditionValue(draft.play.conditions, "dying");
}

function hasDead(draft: CharacterDraft): boolean {
  return conditionValue(draft.play.conditions, "dead") > 0;
}

function label(prefix: string | undefined, suffix: string): string {
  return prefix ? `${prefix} · ${suffix}` : suffix;
}

/**
 * Start-of-turn effects. Fast healing and regeneration restore HP first, then
 * a still-dying character chooses between Heroic Recovery and a recovery check.
 * Regeneration suppression lasts through this turn, including the recovery
 * check, and is cleared at end of turn.
 */
export function resolveStartOfTurn(
  draft: CharacterDraft,
  maxHp: number,
  options: TurnAutomationOptions = {}
): StartOfTurnResult {
  const healingParts = characterTurnHealingParts(draft.play);
  let current = draft;
  let healing = 0;
  const notes: string[] = [];
  if (healingParts.total > 0) {
    const applied = applyHpEditToDraft(draft, Math.max(1, Math.round(maxHp)), {
      type: "heal",
      amount: healingParts.total,
    });
    current = applied.draft;
    healing = applied.healed;
    notes.push(...applied.notes);
  }
  const regenerationActive = characterRegenerationActive(draft.play);
  const dyingBefore = dyingValue(current);
  if (dyingBefore <= 0 || hasDead(current)) {
    return {
      draft: current,
      changed: current !== draft,
      dyingBefore,
      recovery: null,
      heroicRecoveryAvailable: false,
      pendingRecovery: null,
      healing,
      notes,
      ended: dyingBefore <= 0,
      dead: hasDead(current),
    };
  }
  // Having a Hero Point does not replace the mandatory recovery check. The
  // player chooses whether to spend them on Heroic Recovery.
  const heroicRecoveryAvailable = current.play.heroPoints > 0;
  const recoveryDc = recoveryDcForDraft(current, dyingBefore);
  if (heroicRecoveryAvailable) notes.push("Heroic Recovery is available.");
  if (options.deferRecoveryChoice && heroicRecoveryAvailable) {
    notes.push("Choose Heroic Recovery or roll a recovery check.");
    return {
      draft: current,
      changed: current !== draft,
      dyingBefore,
      recovery: null,
      heroicRecoveryAvailable,
      pendingRecovery: { recoveryDc, heroPoints: current.play.heroPoints },
      healing,
      notes,
      ended: false,
      dead: false,
    };
  }

  const recovery = rollFormula("1d20", {
    dc: recoveryDc,
    label: label(options.labelPrefix, "Dying recovery check"),
    rng: options.rng,
  });
  const applied = applyDyingRecovery(current, recovery.degree ?? "failure", {
    regenerationActive,
  });
  return {
    draft: applied.draft,
    changed: applied.draft !== draft,
    dyingBefore,
    recovery,
    heroicRecoveryAvailable,
    pendingRecovery: null,
    healing,
    notes: [...notes, ...applied.notes],
    ended: applied.ended,
    dead: applied.dead,
  };
}

/**
 * End-of-turn persistent damage. PF2e applies all persistent damage at once,
 * updates dying once, then attempts one DC 15 flat check per damage type.
 * A lethal tick stops before the flat checks.
 *
 * Same-type duplicates are normally replaced by the sheet editor. Imported or
 * hand-edited drafts with duplicates are left alone rather than guessing which
 * formula is stronger.
 */
export function resolveEndOfTurn(
  draft: CharacterDraft,
  maxHp: number,
  options: TurnAutomationOptions = {}
): EndOfTurnResult {
  if (hasDead(draft)) {
    return {
      draft,
      changed: false,
      totalDamage: 0,
      rolls: [],
      notes: [],
      dead: true,
    };
  }
  const wasSuppressed = characterHasRegenerationSuppressed(draft.play.conditions);
  const instances = draft.play.persistentDamage.filter(
    (instance) => validateFormula(instance.formula).ok
  );
  if (!instances.length) {
    if (wasSuppressed) {
      return {
        draft: {
          ...draft,
          play: {
            ...draft.play,
            conditions: clearRegenerationSuppression(draft.play.conditions),
          },
        },
        changed: true,
        totalDamage: 0,
        rolls: [],
        notes: ["Regeneration suppression ends."],
        dead: false,
      };
    }
    return {
      draft,
      changed: false,
      totalDamage: 0,
      rolls: [],
      notes: [],
      dead: false,
    };
  }

  let totalDamage = 0;
  const damageRolls = new Map<string, RollResult>();
  for (const instance of instances) {
    const damage = rollFormula(instance.formula, {
      label: label(options.labelPrefix, `Persistent ${instance.type} damage`),
      rng: options.rng,
    });
    damageRolls.set(instance.id, damage);
    totalDamage += Math.max(0, Math.round(damage.total));
  }

  let next = draft;
  let dead = false;
  const notes: string[] = [];
  if (totalDamage > 0) {
    const applied = applyHpEditToDraft(draft, Math.max(1, Math.round(maxHp)), {
      type: "damage",
      amount: totalDamage,
      damageTypes: [...new Set(instances.map((instance) => instance.type))],
    });
    next = applied.draft;
    dead = applied.dead;
    notes.push(...applied.notes);
  }

  const rolls: EndOfTurnRoll[] = [];
  const endedIds = new Set<string>();
  const checksByType = new Map<string, { flatCheck: RollResult; ended: boolean }>();
  for (const instance of instances) {
    const damage = damageRolls.get(instance.id)!;
    if (dead) {
      rolls.push({
        instance,
        damage,
        flatCheck: null,
        ended: false,
        appliedDamage: Math.max(0, Math.round(damage.total)),
      });
      continue;
    }
    // One flat check per damage type, even when an imported/hand-edited draft
    // carries duplicate instances of the same type.
    let check = checksByType.get(instance.type);
    if (!check) {
      const flatCheck = rollFormula("1d20", {
        dc: instance.dc,
        label: label(options.labelPrefix, `Persistent ${instance.type} flat check`),
        rng: options.rng,
      });
      // Flat checks automatically succeed at DC 1 or lower and automatically
      // fail at DC 21 or higher, regardless of the natural d20.
      if (instance.dc <= 1) flatCheck.degree = "success";
      else if (instance.dc >= 21) flatCheck.degree = "failure";
      check = {
        flatCheck,
        ended: flatCheck.degree === "success" || flatCheck.degree === "critical-success",
      };
      checksByType.set(instance.type, check);
    }
    if (check.ended) endedIds.add(instance.id);
    rolls.push({
      instance,
      damage,
      flatCheck: check.flatCheck,
      ended: check.ended,
      appliedDamage: Math.max(0, Math.round(damage.total)),
    });
  }

  if (endedIds.size) {
    next = {
      ...next,
      play: {
        ...next.play,
        persistentDamage: next.play.persistentDamage.filter(
          (instance) => !endedIds.has(instance.id)
        ),
      },
    };
    for (const instance of instances) {
      if (endedIds.has(instance.id)) {
        notes.push(`Persistent ${instance.type} ends.`);
      }
    }
  }

  let suppressionEnded = false;
  if (wasSuppressed && characterHasRegenerationSuppressed(next.play.conditions)) {
    const deactivatedBy = normalizeDamageTypeList(draft.play.regenerationDeactivatedBy);
    const renewed =
      totalDamage > 0 &&
      instances.some((instance) => deactivatedBy.includes(normalizeDamageType(instance.type)));
    if (!renewed) {
      next = {
        ...next,
        play: {
          ...next.play,
          conditions: clearRegenerationSuppression(next.play.conditions),
        },
      };
      notes.push("Regeneration suppression ends.");
      suppressionEnded = true;
    }
  }

  return {
    draft: next,
    changed: totalDamage > 0 || endedIds.size > 0 || suppressionEnded,
    totalDamage,
    rolls,
    notes,
    dead,
  };
}

/**
 * End-of-turn persistent damage for an unlinked token. HP and conditions are
 * applied by the caller so the existing unlinked-token HP helper stays the
 * single source of truth for dying/unconscious/dead.
 */
export function resolveTokenEndOfTurn(
  effects: TokenTurnEffects,
  options: TokenTurnAutomationOptions = {},
  dead = false
): TokenEndOfTurnResult {
  if (dead) {
    return {
      changed: false,
      totalDamage: 0,
      rolls: [],
      remaining: effects.persistentDamage,
      notes: [],
    };
  }
  const instances = effects.persistentDamage.filter(
    (instance) => validateFormula(instance.formula).ok
  );
  if (!instances.length) {
    return {
      changed: false,
      totalDamage: 0,
      rolls: [],
      remaining: effects.persistentDamage,
      notes: [],
    };
  }

  let totalDamage = 0;
  const notes: string[] = [];
  const damageRolls = new Map<string, RollResult>();
  const appliedDamage = new Map<string, number>();
  for (const instance of instances) {
    const damage = rollFormula(instance.formula, {
      label: label(options.labelPrefix, `Persistent ${instance.type} damage`),
      rng: options.rng,
    });
    const raw = Math.max(0, Math.round(damage.total));
    const adjusted = options.adjustDamage
      ? options.adjustDamage(raw, instance.type)
      : { amount: raw, notes: [] };
    const applied = Math.max(0, Math.round(adjusted.amount));
    damageRolls.set(instance.id, damage);
    appliedDamage.set(instance.id, applied);
    totalDamage += applied;
    notes.push(...adjusted.notes);
  }

  const rolls: EndOfTurnRoll[] = [];
  const endedIds = new Set<string>();
  const checksByType = new Map<string, { flatCheck: RollResult; ended: boolean }>();
  for (const instance of instances) {
    const damage = damageRolls.get(instance.id)!;
    let check = checksByType.get(instance.type);
    if (!check) {
      const flatCheck = rollFormula("1d20", {
        dc: instance.dc,
        label: label(options.labelPrefix, `Persistent ${instance.type} flat check`),
        rng: options.rng,
      });
      if (instance.dc <= 1) flatCheck.degree = "success";
      else if (instance.dc >= 21) flatCheck.degree = "failure";
      check = {
        flatCheck,
        ended: flatCheck.degree === "success" || flatCheck.degree === "critical-success",
      };
      checksByType.set(instance.type, check);
    }
    if (check.ended) endedIds.add(instance.id);
    rolls.push({
      instance,
      damage,
      flatCheck: check.flatCheck,
      ended: check.ended,
      appliedDamage: appliedDamage.get(instance.id) ?? 0,
    });
  }

  return {
    changed: totalDamage > 0 || endedIds.size > 0,
    totalDamage,
    rolls,
    remaining: effects.persistentDamage.filter((instance) => !endedIds.has(instance.id)),
    notes,
  };
}
