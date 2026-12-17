import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { exportFoundryActor } from "../src/server/foundryExport";
import { exportPathbuilder, importPathbuilder } from "../src/server/pathbuilder";
import { extractPathbuilderBuild } from "../src/server/pathbuilderInput";
import { contextForDraft } from "../src/server/compendium";
import { computeCharacter, normalizeCharacterDraft } from "../src/shared/rules";
import type {
  AbilityKey,
  Ancestry,
  Background,
  CharacterDraft,
  ClassData,
  Equipment,
  Feat,
  Heritage,
  Spell,
} from "../src/shared/types";

function read<T>(file: string): T[] {
  return JSON.parse(fs.readFileSync(path.resolve("data", "compendium", file), "utf8")) as T[];
}

function byName<T extends { name: string }>(items: T[], name: string): T {
  const found = items.find((item) => item.name === name);
  if (!found) throw new Error(`Missing ${name}`);
  return found;
}

const ancestries = read<Ancestry>("ancestries.json");
const heritages = read<Heritage>("heritages.json");
const backgrounds = read<Background>("backgrounds.json");
const classes = read<ClassData>("classes.json");
const equipment = read<Equipment>("equipment.json");
const feats = read<Feat>("feats.json");
const spells = read<Spell>("spells.json");

const human = byName(ancestries, "Human");
const versatileHuman = byName(heritages, "Versatile Human");
const warrior = byName(backgrounds, "Warrior");
const fighter = byName(classes, "Fighter");
const longsword = byName(equipment, "Longsword");
const hideArmor = byName(equipment, "Hide Armor");
const backpack = byName(equipment, "Backpack");
const toughness = byName(feats, "Toughness");
const fleet = byName(feats, "Fleet");
const naturalAmbition = byName(feats, "Natural Ambition");
const reachSpell = byName(feats, "Reach Spell");
const doubleSlice = byName(feats, "Double Slice");
const shieldBlock = byName(feats, "Shield Block");

const fighterBuild = {
  name: "Round Trip Hero",
  class: "Fighter",
  level: 5,
  ancestry: "Human",
  heritage: "Versatile Human",
  background: "Warrior",
  deity: "Not set",
  keyability: "str",
  age: "29",
  gender: "Nonbinary",
  languages: ["Common", "Dwarven"],
  abilities: {
    str: 19,
    dex: 16,
    con: 16,
    int: 10,
    wis: 12,
    cha: 8,
    breakdown: {
      ancestryFree: ["Str", "Dex"],
      ancestryBoosts: [],
      ancestryFlaws: [],
      backgroundBoosts: ["Str", "Con"],
      classBoosts: ["Str"],
      mapLevelledBoosts: {
        "1": ["Str", "Dex", "Con", "Wis"],
        "5": ["Str", "Con", "Wis", "Dex"],
      },
    },
  },
  proficiencies: {
    perception: 4,
    fortitude: 4,
    reflex: 2,
    will: 2,
    athletics: 4,
    acrobatics: 2,
    crafting: 2,
  },
  feats: [
    ["Toughness", null, "General Feat", 1],
    ["Fleet", null, "General Feat", 3],
    ["Shield Block", null, "Other Feat", 1],
    ["Natural Ambition", null, "Ancestry Feat", 1, "Human Feat 1", "parentChoice", null],
    ["Reach Spell", null, "Class Feat", 1, "Natural Ambition Class Feat", "childChoice", null],
    ["Double Slice", null, "Class Feat", 1],
  ],
  lores: [["Warfare", 2]],
  equipment: [["Backpack", 1, "Invested"]],
  weapons: [{ name: "Longsword", qty: 1, pot: 0 }],
  armor: [{ name: "Hide", qty: 1, pot: 0, res: "", worn: true }],
  money: { gp: 10, sp: 5, cp: 0, pp: 1 },
  spellCasters: [],
  focus: {},
};

function importNormalized(build: Record<string, unknown>): CharacterDraft {
  const imported = importPathbuilder(build);
  return normalizeCharacterDraft(imported.draft, imported.draft.name);
}

describe("Pathbuilder character export", () => {
  it("preserves unequipped weapon state and Free Archetype slots", () => {
    const draft = importNormalized(fighterBuild);
    const weapon = draft.equipment.find((item) => item.itemId === longsword.id)!;
    weapon.equipped = false;
    weapon.invested = false;
    const dedication = byName(feats, "Wizard Dedication");
    draft.feats.freeArchetype["2"] = dedication.id;
    const exported = exportPathbuilder(draft, contextForDraft(draft, true));
    const imported = importNormalized(extractPathbuilderBuild(exported)!);
    expect(imported.equipment.find((item) => item.itemId === longsword.id)).toMatchObject({
      equipped: false,
      invested: false,
    });
    expect(imported.feats.freeArchetype).toEqual({ "2": dedication.id });
    expect(imported.feats.extras).not.toContain(dedication.id);
  });

  it("round-trips identity, boosts, feats, skills, equipment, details, and money", () => {
    const draft = importNormalized(fighterBuild);
    const context = contextForDraft(draft);
    const beforeDerived = computeCharacter(draft, context);
    const exported = exportPathbuilder(draft, context);

    expect(exported.success).toBe(true);
    const extracted = extractPathbuilderBuild(exported);
    expect(extracted).not.toBeNull();
    expect(extracted?.name).toBe("Round Trip Hero");

    const { draft: rawAgain, report } = importPathbuilder(extracted!, {
      contentMode: draft.contentMode,
      includeLegacy: draft.includeLegacy,
    });
    expect(report.unmatched).toEqual([]);
    const again = normalizeCharacterDraft(rawAgain, rawAgain.name);
    const afterDerived = computeCharacter(again, contextForDraft(again));

    expect(again.name).toBe(draft.name);
    expect(again.level).toBe(draft.level);
    expect(again.ancestryId).toBe(human.id);
    expect(again.heritageId).toBe(versatileHuman.id);
    expect(again.backgroundId).toBe(warrior.id);
    expect(again.classId).toBe(fighter.id);
    expect(again.keyAbility).toBe("str");
    expect(again.boosts).toEqual(draft.boosts);
    expect(again.details.age).toBe("29");
    expect(again.details.gender).toBe("Nonbinary");
    expect(again.details.languages).toEqual(["Common", "Dwarven"]);

    expect(again.featChoices[versatileHuman.id]).toEqual([toughness.id]);
    expect(again.featChoices[naturalAmbition.id]).toEqual([reachSpell.id]);
    expect(again.feats.general["3"]).toBe(fleet.id);
    expect(again.feats.class["1"]).toBe(doubleSlice.id);
    expect(again.feats.extras).toEqual([shieldBlock.id]);

    expect(again.skills.increases).toEqual(draft.skills.increases);
    expect(again.skills.lore).toContain("Warfare");
    expect(afterDerived.skills.map((skill) => [skill.id, skill.rank])).toEqual(
      beforeDerived.skills.map((skill) => [skill.id, skill.rank])
    );

    expect(again.currency).toEqual(draft.currency);
    expect(again.wealthBudgetCp).toBeNull();
    const findGear = (items: CharacterDraft["equipment"], itemId: string) =>
      items.find((entry) => entry.itemId === itemId);
    expect(findGear(again.equipment, backpack.id)).toMatchObject({
      quantity: 1,
      equipped: false,
      invested: true,
    });
    expect(findGear(again.equipment, longsword.id)).toMatchObject({
      quantity: 1,
      equipped: true,
      invested: true,
    });
    expect(findGear(again.equipment, hideArmor.id)).toMatchObject({
      quantity: 1,
      equipped: true,
      invested: true,
    });
  });

  it("round-trips weapon, armor, and shield runes", () => {
    const build = {
      ...fighterBuild,
      weapons: [
        {
          name: "Longsword",
          qty: 1,
          pot: 1,
          str: "greater",
          runes: ["Flaming"],
        },
      ],
      armor: [
        {
          name: "Hide",
          qty: 1,
          pot: 1,
          res: "resilient",
          worn: true,
          runes: [],
        },
        {
          name: "Steel Shield",
          qty: 1,
          prof: "shield",
          worn: true,
          runes: ["Reinforcing (Minor)"],
        },
      ],
    };
    const draft = importNormalized(build);
    const exported = exportPathbuilder(draft, contextForDraft(draft));
    const { draft: rawAgain, report } = importPathbuilder(extractPathbuilderBuild(exported)!);
    expect(report.unmatched).toEqual([]);
    const again = normalizeCharacterDraft(rawAgain, rawAgain.name);
    const sword = draft.equipment.find((entry) => entry.itemId === longsword.id);
    const swordAgain = again.equipment.find((entry) => entry.itemId === longsword.id);
    expect([...(swordAgain?.runes ?? [])].sort()).toEqual([...(sword?.runes ?? [])].sort());
    const armor = draft.equipment.find((entry) => entry.itemId === hideArmor.id);
    const armorAgain = again.equipment.find((entry) => entry.itemId === hideArmor.id);
    expect([...(armorAgain?.runes ?? [])].sort()).toEqual([...(armor?.runes ?? [])].sort());
  });

  it("round-trips spontaneous spell state, focus spells, and signature spells", () => {
    const build = {
      ...fighterBuild,
      name: "Round Trip Sorcerer",
      class: "Sorcerer",
      keyability: "cha",
      feats: [["Toughness", null, "General Feat", 1]],
      spellCasters: [
        {
          name: "Sorcerer",
          magicTradition: "occult",
          spellcastingType: "spontaneous",
          spells: [
            { spellLevel: 0, list: ["Light"] },
            { spellLevel: 1, list: ["Fear"] },
            { spellLevel: 3, list: ["Fear"] },
          ],
          signatureSpells: ["Fear"],
        },
      ],
      focus: { occult: { Sorcerer: { focusCantrips: [], focusSpells: ["Fireball"] } } },
    };
    const draft = importNormalized(build);
    const context = contextForDraft(draft);
    const exported = exportPathbuilder(draft, context);
    const { draft: rawAgain, report } = importPathbuilder(extractPathbuilderBuild(exported)!);
    expect(report.unmatched).toEqual([]);
    const again = normalizeCharacterDraft(rawAgain, rawAgain.name);

    expect(again.spells.tradition).toBe("occult");
    expect([...again.spells.cantrips].sort()).toEqual([...draft.spells.cantrips].sort());
    expect([...again.spells.known].sort()).toEqual([...draft.spells.known].sort());
    const fear = byName(spells, "Fear");
    expect(again.spells.knownRanks[fear.id]).toEqual([1, 3]);
    expect(again.spells.signature).toEqual([fear.id]);
    expect([...again.spells.focus].sort()).toEqual([...draft.spells.focus].sort());
  });

  it("round-trips prepared spellbooks and their prepared slots", () => {
    const build = {
      ...fighterBuild,
      name: "Round Trip Wizard",
      class: "Wizard",
      keyability: "int",
      feats: [["Toughness", null, "General Feat", 1]],
      spellCasters: [
        {
          name: "Wizard",
          magicTradition: "arcane",
          spellcastingType: "prepared",
          perDay: [0, 3, 3, 2],
          spells: [
            { spellLevel: 0, list: ["Light"] },
            { spellLevel: 1, list: ["Fear", "Heal"] },
          ],
          prepared: [{ spellLevel: 1, list: ["Fear", "Fear"] }],
        },
      ],
      focus: {},
    };
    const draft = importNormalized(build);
    const exported = exportPathbuilder(draft, contextForDraft(draft));
    const { draft: rawAgain, report } = importPathbuilder(extractPathbuilderBuild(exported)!);
    expect(report.unmatched).toEqual([]);
    expect(report.warnings.join(" ")).not.toContain("per-day slots");
    const again = normalizeCharacterDraft(rawAgain, rawAgain.name);
    expect([...again.spells.spellbook].sort()).toEqual([...draft.spells.spellbook].sort());
    expect(again.spells.preparedByRank).toEqual(draft.spells.preparedByRank);
    expect(again.spells.tradition).toBe("arcane");
    expect(again.spells.known).toEqual([]);
  });

  it("preserves Cleric font preparations and the chosen font spell", () => {
    const build = {
      ...fighterBuild,
      name: "Round Trip Cleric",
      class: "Cleric",
      keyability: "wis",
      feats: [["Toughness", null, "General Feat", 1]],
      spellCasters: [
        {
          name: "Cleric",
          magicTradition: "divine",
          spellcastingType: "prepared",
          perDay: [0, 3, 3, 2],
          spells: [
            { spellLevel: 0, list: ["Light"] },
            { spellLevel: 1, list: ["Heal"] },
            { spellLevel: 3, list: ["Heal"] },
          ],
          prepared: [{ spellLevel: 3, list: ["Heal", "Heal", "Heal", "Heal", "Heal"] }],
        },
        {
          name: "Cleric Font",
          magicTradition: "divine",
          spellcastingType: "prepared",
          spells: [{ spellLevel: 3, list: ["Heal", "Heal", "Heal", "Heal", "Heal"] }],
        },
      ],
      focus: {},
    };
    const draft = importNormalized(build);
    expect(draft.spells.fontChoice).toBe("heal");
    const exported = exportPathbuilder(draft, contextForDraft(draft));
    const { draft: rawAgain, report } = importPathbuilder(extractPathbuilderBuild(exported)!);
    expect(report.unmatched).toEqual([]);
    const again = normalizeCharacterDraft(rawAgain, rawAgain.name);
    expect(again.spells.fontChoice).toBe("heal");
    expect(again.spells.preparedByRank).toEqual(draft.spells.preparedByRank);
  });
});

describe("Foundry PF2e actor export", () => {
  it("links spell items and expended prepared copies to native casting entries", () => {
    const draft = importNormalized({
      ...fighterBuild,
      class: "Wizard",
      keyability: "int",
      spellCasters: [
        {
          name: "Wizard",
          magicTradition: "arcane",
          spellcastingType: "prepared",
          spells: [
            { spellLevel: 0, list: ["Light"] },
            { spellLevel: 1, list: ["Fear"] },
          ],
          prepared: [{ spellLevel: 2, list: ["Fear", "Fear"] }],
        },
      ],
    });
    const fear = draft.spells.preparedByRank["2"][0];
    draft.spells.preparedUsed[`2:${fear}`] = 1;
    draft.spells.innate = [fear];
    draft.spells.innateMax[fear] = 3;
    draft.spells.innateUsed[fear] = 1;
    const actor = exportFoundryActor(draft, contextForDraft(draft)) as {
      items: {
        _id: string;
        name: string;
        type: string;
        system: {
          prepared?: { value: string };
          location?: { value: string; uses?: { max: number; value: number } };
          slots?: Record<string, { prepared: { id: string; expended: boolean }[] }>;
        };
      }[];
    };
    const wizard = actor.items.find(
      (item) => item.name === "Wizard" && item.type === "spellcastingEntry"
    )!;
    const innate = actor.items.find((item) => item.name === "Innate Spells")!;
    const preparedFear = actor.items.find(
      (item) => item.name === "Fear" && item.system.location?.value === wizard._id
    )!;
    const innateFear = actor.items.find(
      (item) => item.name === "Fear" && item.system.location?.value === innate._id
    )!;
    expect(wizard._id).toMatch(/^[a-zA-Z0-9]{16}$/);
    expect(wizard.system.prepared?.value).toBe("prepared");
    expect(wizard.system.slots?.slot2.prepared).toEqual([
      { id: preparedFear._id, expended: true },
      { id: preparedFear._id, expended: false },
    ]);
    expect(innateFear._id).not.toBe(preparedFear._id);
    expect(innateFear.system.location?.uses).toEqual({ max: 3, value: 2 });
  });

  it("exports actor math, embedded items, inventory, and Runehall provenance", () => {
    const draft = importNormalized(fighterBuild);
    const context = contextForDraft(draft);
    const derived = computeCharacter(draft, context);
    const actor = exportFoundryActor(draft, context, {
      characterId: "char_test",
      exportedAt: "2026-12-17T12:00:00.000Z",
    }) as {
      name: string;
      type: string;
      system: {
        abilities: Record<AbilityKey, { mod: number }>;
        attributes: {
          hp: { value: number; max: number };
          ac: { value: number };
          perception: { mod: number };
        };
        saves: Record<string, { mod: number; value: string }>;
        skills: Record<string, { mod: number; rank: number }>;
        details: { level: { value: number } };
        inventory: { coins: { gp: number; sp: number; cp: number } };
      };
      items: { name: string; type: string; flags: { runehall?: { sourceId?: string } } }[];
      flags: { runehall: { format: string; characterId: string; exportedAt: string } };
    };

    expect(actor.name).toBe("Round Trip Hero");
    expect(actor.type).toBe("character");
    expect(actor.flags.runehall.format).toBe("runehall-foundry-actor");
    expect(actor.flags.runehall.characterId).toBe("char_test");
    expect(actor.flags.runehall.exportedAt).toBe("2026-12-17T12:00:00.000Z");
    expect(actor.system.details.level.value).toBe(5);
    expect(actor.system.attributes.hp.max).toBe(derived.maxHp);
    expect(actor.system.attributes.hp.value).toBe(derived.currentHp);
    expect(actor.system.attributes.ac.value).toBe(derived.ac);
    expect(actor.system.abilities.str.mod).toBe(derived.abilityMods.str);
    expect(actor.system.saves.fortitude.mod).toBe(derived.saves.fortitude);
    expect(actor.system.skills.athletics.mod).toBe(
      derived.skills.find((skill) => skill.id === "athletics")?.mod
    );
    expect(actor.system.attributes.perception.mod).toBe(derived.perception);
    expect(actor.system.inventory.coins).toEqual({ pp: 0, gp: 20, sp: 5, cp: 0 });

    const itemNames = actor.items.map((item) => `${item.type}:${item.name}`);
    expect(itemNames).toEqual(
      expect.arrayContaining([
        "ancestry:Human",
        "heritage:Versatile Human",
        "background:Warrior",
        "class:Fighter",
        `feat:${toughness.name}`,
        `feat:${fleet.name}`,
        `feat:${naturalAmbition.name}`,
        `feat:${reachSpell.name}`,
        `feat:${doubleSlice.name}`,
        "weapon:Longsword",
        "armor:Hide Armor",
        "backpack:Backpack",
      ])
    );
    expect(
      actor.items.find((item) => item.type === "weapon" && item.name === "Longsword")?.flags
        .runehall?.sourceId
    ).toBe(longsword.id);
  });
});
