import { applyAttackPenalty, signed } from "../../../shared/dice";
import { actionSkillChecks } from "../../../shared/actionChecks";
import { formatActionCost } from "../../../shared/actionCost";
import type { ClassAction } from "../../../shared/classActions";
import { titleCase } from "../../../shared/rules";
import { spellAttackMode, spellRollParts, type SpellRollPart } from "../../../shared/spellcasting";
import { ABILITY_LABELS } from "../../../shared/types";
import type {
  ActionRef,
  CharacterContext,
  CharacterFavorite,
  DerivedAttack,
  DerivedCharacter,
  DerivedLore,
  DerivedSkill,
  DiceRollMeta,
  FavoriteRoll,
  RollFollowUps,
  SaveKey,
  Spell,
} from "../../../shared/types";

const SAVE_LABELS: Record<SaveKey, string> = {
  fortitude: "Fortitude",
  reflex: "Reflex",
  will: "Will",
};

const SAVE_KEYS: SaveKey[] = ["fortitude", "reflex", "will"];

/** Readable action cost for a favorite, omitted when the source has no action cost. */
function favoriteActionCost(
  actions: string | number | null | undefined,
  actionType?: string | null
): { actionCost?: string } {
  const text = formatActionCost(actions, actionType);
  return text === "Ability" || text === "Passive" ? {} : { actionCost: text };
}

export function damageRollMeta(
  damageType: string | undefined,
  extra: NonNullable<DiceRollMeta["damage"]> = {}
): DiceRollMeta {
  const damage: NonNullable<DiceRollMeta["damage"]> = { ...extra };
  if (damageType) damage.damageType = damageType;
  return Object.keys(damage).length ? { rollKind: "damage", damage } : { rollKind: "damage" };
}

/**
 * Damage and critical damage a weapon attack card can offer as follow-up
 * rolls. Extra damage (sneak attack, runes) stays a separate sheet roll.
 */
export function attackFollowUp(attack: DerivedAttack): RollFollowUps {
  const nonlethal = attack.traits.includes("nonlethal");
  const base = damageRollMeta(attack.damageType, nonlethal ? { nonlethal: true } : {});
  const followUp: RollFollowUps = {
    damage: {
      formula: attack.damageFormula,
      label: `${attack.name} damage`,
      ...(base.damage ? { damage: base.damage } : {}),
    },
  };
  if (attack.criticalFormula) {
    const crit = damageRollMeta(attack.damageType, {
      critical: true,
      ...(nonlethal ? { nonlethal: true } : {}),
    });
    followUp.critical = {
      formula: attack.criticalFormula,
      label: `${attack.name} critical damage`,
      ...(crit.damage ? { damage: crit.damage } : {}),
    };
  }
  return followUp;
}

/** Roll metadata for a weapon attack, including its damage follow-ups. */
export function attackRollMeta(attack: DerivedAttack): DiceRollMeta {
  return { rollKind: "attack", followUp: attackFollowUp(attack) };
}

export function spellPartRollMeta(part: SpellRollPart): DiceRollMeta {
  if (part.healing) return { rollKind: "heal" };
  return damageRollMeta(part.type, part.splash ? { splash: true } : {});
}

function withMeta(
  base: Omit<FavoriteRoll, "rollKind" | "damage" | "upgradeSuccess">,
  meta?: DiceRollMeta,
  upgradeSuccess = false
): FavoriteRoll {
  return {
    ...base,
    ...(upgradeSuccess ? { upgradeSuccess: true } : {}),
    ...(meta?.rollKind ? { rollKind: meta.rollKind } : {}),
    ...(meta?.damage ? { damage: meta.damage } : {}),
  };
}

export function weaponFavoriteId(attackId: string): string {
  return `weapon:${attackId}`;
}

export function spellFavoriteId(spellId: string): string {
  return `spell:${spellId}`;
}

export function skillFavoriteId(skillId: string): string {
  return `skill:${skillId}`;
}

export function loreFavoriteId(name: string): string {
  return `lore:${name.toLowerCase()}`;
}

export function saveFavoriteId(save: SaveKey): string {
  return `save:${save}`;
}

export function classFavoriteId(actionId: string): string {
  return `class:${actionId}`;
}

export function actionFavoriteId(actionId: string): string {
  return `action:${actionId}`;
}

export function buildWeaponFavorite(attack: DerivedAttack): CharacterFavorite {
  const agile = attack.traits.includes("agile");
  const secondPenalty = agile ? 4 : 5;
  const nonlethal = attack.traits.includes("nonlethal");
  const rolls: FavoriteRoll[] = [
    withMeta(
      {
        shortLabel: `Attack ${signed(attack.attackBonus)}`,
        label: attack.consumesSource ? `${attack.name} throw` : `${attack.name} attack`,
        formula: attack.attackFormula,
      },
      { rollKind: "attack" }
    ),
    withMeta(
      {
        shortLabel: `2nd ${signed(attack.attackBonus - secondPenalty)}`,
        label: `${attack.name} attack (2nd)`,
        formula: applyAttackPenalty(attack.attackFormula, secondPenalty),
      },
      { rollKind: "attack" }
    ),
    withMeta(
      {
        shortLabel: `Damage ${attack.damageFormula} ${attack.damageType}`,
        label: `${attack.name} damage`,
        formula: attack.damageFormula,
      },
      damageRollMeta(attack.damageType, nonlethal ? { nonlethal: true } : {})
    ),
  ];
  if (attack.twoHandDamageFormula) {
    rolls.push(
      withMeta(
        {
          shortLabel: `2H ${attack.twoHandDamageFormula} ${attack.damageType}`,
          label: `${attack.name} two-handed damage`,
          formula: attack.twoHandDamageFormula,
        },
        damageRollMeta(attack.damageType, nonlethal ? { nonlethal: true } : {})
      )
    );
  }
  if (attack.criticalFormula) {
    rolls.push(
      withMeta(
        {
          shortLabel: `Crit ${attack.criticalFormula} ${attack.damageType}`,
          label: `${attack.name} critical damage`,
          formula: attack.criticalFormula,
        },
        damageRollMeta(attack.damageType, {
          critical: true,
          ...(nonlethal ? { nonlethal: true } : {}),
        })
      )
    );
  }
  return {
    id: weaponFavoriteId(attack.id),
    kind: "weapon",
    name: attack.name,
    detail: `${signed(attack.attackBonus)} to hit · ${attack.damageFormula} ${attack.damageType}`,
    rolls,
    ...favoriteActionCost(1),
  };
}

export function buildSkillFavorite(skill: DerivedSkill): CharacterFavorite {
  return {
    id: skillFavoriteId(skill.id),
    kind: "check",
    name: skill.name,
    detail: `${signed(skill.mod)} · ${ABILITY_LABELS[skill.ability]}`,
    rolls: [
      withMeta(
        {
          shortLabel: `Roll ${signed(skill.mod)}`,
          label: `${skill.name} check`,
          formula: `1d20${signed(skill.mod)}`,
        },
        { rollKind: "check" }
      ),
    ],
  };
}

export function buildLoreFavorite(lore: DerivedLore): CharacterFavorite {
  return {
    id: loreFavoriteId(lore.name),
    kind: "check",
    name: lore.name,
    detail: `${signed(lore.mod)} · Lore`,
    rolls: [
      withMeta(
        {
          shortLabel: `Roll ${signed(lore.mod)}`,
          label: `${lore.name} check`,
          formula: `1d20${signed(lore.mod)}`,
        },
        { rollKind: "check" }
      ),
    ],
  };
}

export function buildSaveFavorite(save: SaveKey, derived: DerivedCharacter): CharacterFavorite {
  const mod = derived.saves[save];
  const upgrade = Boolean(derived.saveUpgrades[save]);
  return {
    id: saveFavoriteId(save),
    kind: "save",
    name: SAVE_LABELS[save],
    detail: `${signed(mod)}${upgrade ? " · upgrades success" : ""}`,
    rolls: [
      withMeta(
        {
          shortLabel: `Roll ${signed(mod)}`,
          label: `${SAVE_LABELS[save]} save`,
          formula: `1d20${signed(mod)}`,
        },
        { rollKind: "check" },
        upgrade
      ),
    ],
  };
}

export function buildPerceptionFavorite(derived: DerivedCharacter): CharacterFavorite {
  return {
    id: "perception",
    kind: "check",
    name: "Perception",
    detail: signed(derived.perception),
    rolls: [
      withMeta(
        {
          shortLabel: `Roll ${signed(derived.perception)}`,
          label: "Perception",
          formula: `1d20${signed(derived.perception)}`,
        },
        { rollKind: "check" }
      ),
    ],
  };
}

export function buildInitiativeFavorite(derived: DerivedCharacter): CharacterFavorite {
  return {
    id: "initiative",
    kind: "check",
    name: "Initiative",
    detail: signed(derived.initiative),
    rolls: [
      withMeta(
        {
          shortLabel: `Roll ${signed(derived.initiative)}`,
          label: "Initiative",
          formula: `1d20${signed(derived.initiative)}`,
        },
        { rollKind: "check" }
      ),
    ],
  };
}

export function spellFavoriteProfile(
  group: string,
  derived: DerivedCharacter
): { attack: number | null; dc: number | null } {
  if (group === "Focus") {
    return {
      attack: derived.focusSpellAttack ?? derived.spellAttack,
      dc: derived.focusSpellDc ?? derived.spellDc,
    };
  }
  if (group === "Innate") {
    return { attack: derived.innateSpellAttack, dc: derived.innateSpellDc };
  }
  if (group === "Multiclass") {
    return {
      attack: derived.multiclassCaster?.spellAttack ?? derived.spellAttack,
      dc: derived.multiclassCaster?.spellDc ?? derived.spellDc,
    };
  }
  return { attack: derived.spellAttack, dc: derived.spellDc };
}

function spellRankLabel(spell: Spell, castRank: number): string {
  if (spell.rank === 0) return castRank > 1 ? `Cantrip · rank ${castRank}` : "Cantrip";
  return `Rank ${castRank}`;
}

export function buildSpellFavorite({
  spell,
  group,
  attack,
  castRank,
  amped = false,
  strike = null,
}: {
  spell: Spell;
  group: string;
  attack: number | null;
  castRank: number;
  amped?: boolean;
  strike?: DerivedAttack | null;
}): CharacterFavorite | null {
  const rank = Math.max(1, Math.min(10, Math.round(castRank || spell.rank || 1)));
  const attackMode = spellAttackMode(spell);
  const rolls: FavoriteRoll[] = [];
  if (attackMode === "spell" && attack !== null) {
    const formula = `1d20${signed(attack)}`;
    rolls.push(
      withMeta(
        {
          shortLabel: `Attack ${signed(attack)}`,
          label: `${spell.name} spell attack`,
          formula,
        },
        { rollKind: "attack" }
      ),
      withMeta(
        {
          shortLabel: `2nd ${signed(attack - 5)}`,
          label: `${spell.name} spell attack (2nd)`,
          formula: applyAttackPenalty(formula, 5),
        },
        { rollKind: "attack" }
      )
    );
  } else if (
    strike &&
    (attackMode === "melee-strike" || attackMode === "ranged-strike" || attackMode === "strike")
  ) {
    const penalty = strike.traits.includes("agile") ? 4 : 5;
    rolls.push(
      withMeta(
        {
          shortLabel: `Strike ${signed(strike.attackBonus)}`,
          label: `${spell.name} Strike (${strike.name})`,
          formula: strike.attackFormula,
        },
        { rollKind: "attack" }
      ),
      withMeta(
        {
          shortLabel: `2nd ${signed(strike.attackBonus - penalty)}`,
          label: `${spell.name} Strike (2nd, ${strike.name})`,
          formula: applyAttackPenalty(strike.attackFormula, penalty),
        },
        { rollKind: "attack" }
      )
    );
  }
  for (const part of spellRollParts(spell, rank, { amped })) {
    rolls.push(
      withMeta(
        {
          shortLabel: `${part.healing ? "Heal" : "Damage"} ${part.label}`,
          label: part.rollLabel,
          formula: part.formula,
        },
        spellPartRollMeta(part)
      )
    );
  }
  if (!rolls.length) return null;
  return {
    id: spellFavoriteId(spell.id),
    kind: "spell",
    name: spell.name,
    detail: `${spellRankLabel(spell, rank)} · ${group}`,
    rolls,
    spellGroup: group,
    castRank: rank,
    ...(amped ? { amped: true } : {}),
    ...(strike ? { strikeId: strike.id } : {}),
    ...favoriteActionCost(spell.actions, spell.actionType),
  };
}

export function buildClassActionFavorite(ability: ClassAction): CharacterFavorite | null {
  const rolls: FavoriteRoll[] = [];
  if (ability.attack) {
    rolls.push(
      withMeta(
        {
          shortLabel: `Attack ${signed(ability.attack.bonus)}`,
          label: `${ability.name} attack`,
          formula: ability.attack.formula,
        },
        { rollKind: "attack" }
      )
    );
  }
  for (const damage of ability.damage) {
    rolls.push(
      withMeta(
        {
          shortLabel: damage.label,
          label: `${ability.name} ${damage.label}`,
          formula: damage.formula,
        },
        damageRollMeta(damage.type)
      )
    );
  }
  if (!rolls.length) return null;
  return {
    id: classFavoriteId(ability.id),
    kind: "ability",
    name: ability.name,
    detail: ability.summary,
    rolls,
    ...favoriteActionCost(ability.actionCost),
  };
}

export interface SheetActionCheck {
  skill: string;
  name: string;
  modifier?: number;
  mod: number;
  totalMod: number;
  formula: string;
  label: string;
  shortLabel: string;
}

export function sheetActionChecks(
  action: ActionRef,
  derived: DerivedCharacter
): SheetActionCheck[] {
  return actionSkillChecks(action).flatMap((check) => {
    let mod: number;
    if (check.skill === "perception") {
      mod = derived.perception;
    } else {
      const skill = derived.skills.find((entry) => entry.id === check.skill);
      if (!skill) return [];
      // Armor check penalties do not apply to checks with the attack trait
      // (Grapple, Shove, Trip, Disarm, Escape...).
      const armorPenalty = action.traits.some((trait) => trait.toLowerCase() === "attack")
        ? (skill.math?.parts.find((part) => part.label === "Armor check penalty")?.value ?? 0)
        : 0;
      mod = skill.mod - armorPenalty;
    }
    const totalMod = mod + (check.modifier ?? 0);
    return [
      {
        skill: check.skill,
        name: check.name,
        ...(check.modifier !== undefined ? { modifier: check.modifier } : {}),
        mod,
        totalMod,
        formula: `1d20${signed(totalMod)}`,
        label: `${action.name} (${check.name})`,
        shortLabel: `${check.name} ${signed(totalMod)}`,
      },
    ];
  });
}

export function buildActionFavorite(
  action: ActionRef,
  checks: SheetActionCheck[]
): CharacterFavorite | null {
  if (!checks.length) return null;
  return {
    id: actionFavoriteId(action.id),
    kind: "action",
    name: action.name,
    detail: titleCase(action.category),
    rolls: checks.map((check) =>
      withMeta(
        {
          shortLabel: check.shortLabel,
          label: check.label,
          formula: check.formula,
        },
        { rollKind: "check" }
      )
    ),
    ...favoriteActionCost(action.actions, action.actionType),
  };
}

export interface FavoriteRefreshContext {
  derived: DerivedCharacter;
  context: CharacterContext;
  actions: ActionRef[];
  classActions: ClassAction[];
}

/**
 * Recompute a stored favorite's formulas from the character's latest derived
 * state. Returns null when the source is no longer available (or its data has
 * not loaded yet), so callers can leave the existing snapshot untouched.
 */
export function refreshFavorite(
  favorite: CharacterFavorite,
  { derived, context, actions, classActions }: FavoriteRefreshContext
): CharacterFavorite | null {
  if (favorite.id === "perception") return buildPerceptionFavorite(derived);
  if (favorite.id === "initiative") return buildInitiativeFavorite(derived);
  if (favorite.id.startsWith("weapon:")) {
    const attack = derived.attacks.find((entry) => weaponFavoriteId(entry.id) === favorite.id);
    return attack ? buildWeaponFavorite(attack) : null;
  }
  if (favorite.id.startsWith("spell:")) {
    const spell = context.spells[favorite.id.slice("spell:".length)];
    if (!spell) return null;
    const group = favorite.spellGroup ?? "Spells";
    const profile = spellFavoriteProfile(group, derived);
    const attackMode = spellAttackMode(spell);
    let strike: DerivedAttack | null = null;
    if (
      attackMode === "melee-strike" ||
      attackMode === "ranged-strike" ||
      attackMode === "strike"
    ) {
      const candidates =
        attackMode === "melee-strike"
          ? derived.attacks.filter((entry) => !entry.ranged)
          : attackMode === "ranged-strike"
            ? derived.attacks.filter((entry) => entry.ranged)
            : derived.attacks;
      strike = candidates.find((entry) => entry.id === favorite.strikeId) ?? candidates[0] ?? null;
    }
    return buildSpellFavorite({
      spell,
      group,
      attack: profile.attack,
      castRank: favorite.castRank ?? Math.max(1, spell.rank),
      amped: favorite.amped === true,
      strike,
    });
  }
  if (favorite.id.startsWith("skill:")) {
    const skill = derived.skills.find((entry) => skillFavoriteId(entry.id) === favorite.id);
    return skill ? buildSkillFavorite(skill) : null;
  }
  if (favorite.id.startsWith("lore:")) {
    const lore = derived.lore.find((entry) => loreFavoriteId(entry.name) === favorite.id);
    return lore ? buildLoreFavorite(lore) : null;
  }
  if (favorite.id.startsWith("save:")) {
    const save = favorite.id.slice("save:".length) as SaveKey;
    return SAVE_KEYS.includes(save) ? buildSaveFavorite(save, derived) : null;
  }
  if (favorite.id.startsWith("class:")) {
    const ability = classActions.find((entry) => classFavoriteId(entry.id) === favorite.id);
    return ability ? buildClassActionFavorite(ability) : null;
  }
  if (favorite.id.startsWith("action:")) {
    if (!actions.length) return null;
    const action = actions.find((entry) => actionFavoriteId(entry.id) === favorite.id);
    if (!action) return null;
    return buildActionFavorite(action, sheetActionChecks(action, derived));
  }
  return null;
}
