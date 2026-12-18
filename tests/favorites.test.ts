import { describe, expect, it } from "vitest";
import {
  FAVORITE_LIMIT,
  addFavorite,
  favoriteRollMeta,
  favoritesEqual,
  normalizeFavorites,
  removeFavorite,
  toggleFavorite,
} from "../src/shared/favorites";
import { emptyCharacterDraft, normalizeCharacterDraft } from "../src/shared/rules";
import type {
  ActionRef,
  CharacterContext,
  CharacterFavorite,
  DerivedAttack,
  DerivedCharacter,
  DerivedSkill,
  Spell,
} from "../src/shared/types";
import type { ClassAction } from "../src/shared/classActions";
import {
  actionFavoriteId,
  buildActionFavorite,
  buildClassActionFavorite,
  buildInitiativeFavorite,
  buildLoreFavorite,
  buildPerceptionFavorite,
  buildSaveFavorite,
  buildSkillFavorite,
  buildSpellFavorite,
  buildWeaponFavorite,
  refreshFavorite,
  sheetActionChecks,
  weaponFavoriteId,
} from "../src/client/components/sheet/sheetFavorites";

const longsword: DerivedAttack = {
  id: "weapon:longsword",
  name: "Longsword",
  sourceItemId: "longsword",
  attackBonus: 9,
  attackFormula: "1d20+9",
  damageFormula: "1d8+4",
  criticalFormula: "2d8+8",
  twoHandDamageFormula: "1d10+4",
  damageType: "slashing",
  traits: ["versatile-p"],
  hands: 1,
  ranged: false,
  notes: "",
};

const sampleSpell = {
  id: "spell:fire-ray",
  name: "Fire Ray",
  type: "spell",
  rank: 1,
  source: "Test",
  license: "ORC",
  remaster: true,
  playtest: false,
  traditions: ["arcane", "primal"],
  rarity: "common",
  traits: ["attack", "fire"],
  actionType: "action",
  actions: "2",
  range: "60 feet",
  area: "",
  targets: "1 creature",
  duration: "",
  cost: "",
  requirements: "",
  defense: null,
  damage: [{ formula: "2d6", type: "fire" }],
  damageText: "2d6 fire",
  heightening: null,
  description: "Make a spell attack roll against the target's AC.",
} as Spell;

const sampleAction = {
  id: "action:trip",
  name: "Trip",
  type: "action",
  actionType: "action",
  actions: 1,
  category: "skill",
  rarity: "common",
  traits: ["attack"],
  description: "",
  pack: "skill",
  group: "",
  source: "Test",
  license: "ORC",
  remaster: true,
  playtest: false,
} as ActionRef;

const sampleClassAction: ClassAction = {
  id: "inventor-explode",
  name: "Explode",
  actionCost: "◆◆",
  summary: "Basic Reflex DC 17 · 5-foot emanation",
  damage: [{ label: "2d6 fire", formula: "2d6", type: "fire" }],
  notes: [],
};

function sampleDerived(overrides: Partial<DerivedCharacter> = {}): DerivedCharacter {
  return {
    saves: { fortitude: 7, reflex: 5, will: 3 },
    saveUpgrades: { fortitude: false, reflex: true, will: false },
    perception: 6,
    initiative: 6,
    skills: [
      {
        id: "athletics",
        name: "Athletics",
        ability: "str",
        rank: 1,
        mod: 7,
        trained: true,
        math: {
          total: 7,
          parts: [
            { label: "Ability", value: 4 },
            { label: "Proficiency", value: 3 },
            { label: "Armor check penalty", value: 0 },
          ],
        },
      },
      {
        id: "stealth",
        name: "Stealth",
        ability: "dex",
        rank: 1,
        mod: 5,
        trained: true,
        math: {
          total: 5,
          parts: [
            { label: "Ability", value: 2 },
            { label: "Proficiency", value: 3 },
            { label: "Armor check penalty", value: -1 },
          ],
        },
      },
    ],
    lore: [{ name: "Warfare Lore", mod: 4, rank: 1 }],
    attacks: [longsword],
    spellAttack: 8,
    spellDc: 18,
    focusSpellAttack: 7,
    focusSpellDc: 17,
    innateSpellAttack: null,
    innateSpellDc: null,
    ...overrides,
  } as unknown as DerivedCharacter;
}

describe("favorites data", () => {
  it("normalizes stored favorites and rejects invalid rolls", () => {
    const normalized = normalizeFavorites([
      {
        id: " weapon:weapon:longsword ",
        kind: "weapon",
        name: " Longsword ",
        detail: " +9 to hit ",
        rolls: [
          {
            shortLabel: "Attack +9",
            label: "Longsword attack",
            formula: "1d20+9",
            rollKind: "attack",
          },
          { shortLabel: "Bad", label: "Bad", formula: "not-dice" },
        ],
      },
      {
        id: "weapon:weapon:longsword",
        kind: "weapon",
        name: "Duplicate",
        rolls: [{ shortLabel: "x", label: "x", formula: "1d4" }],
      },
      {
        id: "no-rolls",
        kind: "spell",
        name: "Empty",
        rolls: [{ shortLabel: "x", label: "x", formula: "1d4+" }],
      },
      {
        id: "spell:fire-ray",
        kind: "spell",
        name: "Fire Ray",
        detail: "Rank 1 · Spells",
        spellGroup: "Spells",
        castRank: 3,
        amped: true,
        rolls: [
          {
            shortLabel: "Damage 2d6 fire",
            label: "Fire Ray damage (fire)",
            formula: "2d6",
            rollKind: "damage",
            damage: { damageType: "fire", magical: true },
          },
        ],
      },
    ]);

    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({
      id: "weapon:weapon:longsword",
      kind: "weapon",
      name: "Longsword",
      detail: "+9 to hit",
    });
    expect(normalized[0]!.rolls).toHaveLength(1);
    expect(normalized[1]).toMatchObject({
      id: "spell:fire-ray",
      castRank: 3,
      amped: true,
      spellGroup: "Spells",
    });
    expect(normalized[1]!.rolls[0]!.damage).toEqual({ damageType: "fire", magical: true });
  });

  it("adds, toggles, removes, and caps favorites", () => {
    const weapon = buildWeaponFavorite(longsword);
    expect(toggleFavorite([], weapon)).toEqual([weapon]);
    expect(toggleFavorite([weapon], weapon)).toEqual([]);
    expect(addFavorite([weapon], weapon)).toHaveLength(1);
    expect(removeFavorite([weapon], weapon.id)).toEqual([]);
    const full = Array.from({ length: FAVORITE_LIMIT }, (_entry, index) => ({
      ...weapon,
      id: `weapon:${index}`,
    }));
    expect(addFavorite(full, { ...weapon, id: "weapon:overflow" })).toHaveLength(FAVORITE_LIMIT);
  });

  it("round-trips favorites through character draft normalization", () => {
    const draft = emptyCharacterDraft("Favorite Fighter");
    draft.play.favorites = [buildWeaponFavorite(longsword)];
    const normalized = normalizeCharacterDraft(JSON.parse(JSON.stringify(draft)));
    expect(normalized.play.favorites).toEqual(draft.play.favorites);
    expect(emptyCharacterDraft("Fresh").play.favorites).toEqual([]);
  });

  it("converts favorite roll metadata for the table", () => {
    const weapon = buildWeaponFavorite(longsword);
    const damage = weapon.rolls.find((roll) => roll.rollKind === "damage");
    expect(damage).toBeDefined();
    expect(favoriteRollMeta(damage!)).toEqual({
      rollKind: "damage",
      damage: { damageType: "slashing" },
    });
  });
});

describe("favorite builders", () => {
  it("builds weapon attack, MAP, damage, two-handed, and critical rolls", () => {
    const favorite = buildWeaponFavorite(longsword);
    expect(favorite.id).toBe(weaponFavoriteId(longsword.id));
    expect(favorite.kind).toBe("weapon");
    expect(favorite.rolls.map((roll) => roll.shortLabel)).toEqual([
      "Attack +9",
      "2nd +4",
      "Damage 1d8+4 slashing",
      "2H 1d10+4 slashing",
      "Crit 2d8+8 slashing",
    ]);
    expect(favorite.rolls[1]!.formula).toBe("1d20+4");
    expect(favorite.rolls[4]!.damage).toMatchObject({ critical: true, damageType: "slashing" });
    expect(favorite.actionCost).toBe("1 action");
    expect(normalizeFavorites([favorite])[0]).toEqual(favorite);
  });

  it("drops a malformed action cost but keeps readable ones", () => {
    const favorite = buildWeaponFavorite(longsword);
    expect(normalizeFavorites([{ ...favorite, actionCost: 3 }])[0]!.actionCost).toBeUndefined();
    expect(normalizeFavorites([{ ...favorite, actionCost: "Reaction" }])[0]!.actionCost).toBe(
      "Reaction"
    );
  });

  it("builds spell attack and damage rolls at the selected rank", () => {
    const favorite = buildSpellFavorite({
      spell: sampleSpell,
      group: "Spells",
      attack: 8,
      castRank: 2,
    });
    expect(favorite).not.toBeNull();
    expect(favorite!.id).toBe("spell:spell:fire-ray");
    expect(favorite!.detail).toBe("Rank 2 · Spells");
    expect(favorite!.castRank).toBe(2);
    expect(favorite!.rolls.map((roll) => roll.shortLabel)).toEqual([
      "Attack +8",
      "2nd +3",
      "Damage 2d6 fire",
    ]);
    expect(favorite!.rolls[2]).toMatchObject({
      label: "Fire Ray damage (fire)",
      formula: "2d6",
      rollKind: "damage",
      damage: { damageType: "fire" },
    });
    expect(normalizeFavorites([favorite])[0]).toEqual(favorite);
    expect(
      buildSpellFavorite({
        spell: {
          ...sampleSpell,
          traits: [],
          damage: null,
          damageText: "",
          description: "A quiet utility spell.",
        },
        group: "Spells",
        attack: 8,
        castRank: 1,
      })
    ).toBeNull();
  });

  it("builds checks, saves, abilities, and actions with matching formulas", () => {
    const derived = sampleDerived();
    const skill = buildSkillFavorite(derived.skills[0] as DerivedSkill);
    expect(skill).toMatchObject({
      id: "skill:athletics",
      name: "Athletics",
      detail: "+7 · Strength",
    });
    expect(skill.rolls[0]).toMatchObject({
      shortLabel: "Roll +7",
      label: "Athletics check",
      formula: "1d20+7",
      rollKind: "check",
    });

    const lore = buildLoreFavorite(derived.lore[0]!);
    expect(lore.id).toBe("lore:warfare lore");
    expect(lore.rolls[0]!.formula).toBe("1d20+4");

    const reflex = buildSaveFavorite("reflex", derived);
    expect(reflex).toMatchObject({ id: "save:reflex", name: "Reflex" });
    expect(reflex.rolls[0]!.formula).toBe("1d20+5");
    expect(reflex.rolls[0]!.upgradeSuccess).toBe(true);

    expect(buildPerceptionFavorite(derived).rolls[0]!.formula).toBe("1d20+6");
    expect(buildInitiativeFavorite(derived).rolls[0]!.formula).toBe("1d20+6");

    const ability = buildClassActionFavorite(sampleClassAction);
    expect(ability).toMatchObject({ id: "class:inventor-explode", kind: "ability" });
    expect(ability!.rolls[0]).toMatchObject({
      shortLabel: "2d6 fire",
      label: "Explode 2d6 fire",
      formula: "2d6",
      damage: { damageType: "fire" },
    });

    const actionChecks = sheetActionChecks(sampleAction, derived);
    expect(actionChecks).toHaveLength(1);
    expect(actionChecks[0]).toMatchObject({
      name: "Athletics",
      totalMod: 7,
      formula: "1d20+7",
      label: "Trip (Athletics)",
    });
    const trip = buildActionFavorite(sampleAction, actionChecks);
    expect(trip).toMatchObject({
      id: actionFavoriteId(sampleAction.id),
      kind: "action",
      name: "Trip",
      detail: "Skill",
    });
    expect(normalizeFavorites([trip])[0]).toEqual(trip);
    expect(buildActionFavorite(sampleAction, [])).toBeNull();
  });

  it("refreshes stored favorites when derived modifiers change", () => {
    const oldFavorite = buildWeaponFavorite(longsword);
    const stronger = { ...longsword, attackBonus: 11, attackFormula: "1d20+11" };
    const refreshed = refreshFavorite(oldFavorite, {
      derived: sampleDerived({ attacks: [stronger] }),
      context: {} as CharacterContext,
      actions: [],
      classActions: [],
    });
    expect(refreshed).not.toBeNull();
    expect(refreshed!.rolls[0]!.formula).toBe("1d20+11");
    expect(favoritesEqual(oldFavorite, refreshed!)).toBe(false);

    const spellFavorite = buildSpellFavorite({
      spell: sampleSpell,
      group: "Spells",
      attack: 8,
      castRank: 2,
    })!;
    const refreshedSpell = refreshFavorite(spellFavorite, {
      derived: sampleDerived({ spellAttack: 10 }),
      context: { spells: { "spell:fire-ray": sampleSpell } } as unknown as CharacterContext,
      actions: [],
      classActions: [],
    });
    expect(refreshedSpell!.rolls[0]!.formula).toBe("1d20+10");
    expect(refreshedSpell!.castRank).toBe(2);

    const unknown: CharacterFavorite = { ...oldFavorite, id: "action:not-loaded" };
    expect(
      refreshFavorite(unknown, {
        derived: sampleDerived(),
        context: {} as CharacterContext,
        actions: [],
        classActions: [],
      })
    ).toBeNull();
  });
});
