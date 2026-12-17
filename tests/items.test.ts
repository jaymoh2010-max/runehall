import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { automationForEquipment } from "../src/shared/automation";
import { ITEM_EFFECTS, collectItemEffects, mergeEffects } from "../src/shared/effects";
import {
  characterSummary,
  computeCharacter,
  emptyCharacterDraft,
  intrinsicArmorRunes,
  requiredExtraSkills,
} from "../src/shared/rules";
import type {
  Ancestry,
  Background,
  CharacterContext,
  ClassData,
  Equipment,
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
const backgrounds = read<Background>("backgrounds.json");
const classes = read<ClassData>("classes.json");
const equipment = read<Equipment>("equipment.json");

const human = byName(ancestries, "Human");
const warrior = byName(backgrounds, "Warrior");
const fighter = byName(classes, "Fighter");
const healerGloves = byName(equipment, "Healer's Gloves");
const greaterHealerGloves = byName(equipment, "Healer's Gloves (Greater)");
const demonMask = byName(equipment, "Demon Mask");
const bandsOfForce = byName(equipment, "Bands of Force");
const greaterBandsOfForce = byName(equipment, "Bands of Force (Greater)");
const thirdEye = byName(equipment, "Amulet of the Third Eye");
const beltOfStrength = byName(equipment, "Belt of Giant Strength");
const bracersOfStrength = byName(equipment, "Bracers of Strength");
const bracersOfHammers = byName(equipment, "Bracers of Hammers");
const kinshipAmulet = byName(equipment, "Amulet of Kinship's Strength");
const storytellingAmulet = byName(equipment, "Uzunjati Storytelling Amulet");
const assassinBracers = byName(equipment, "Assassin's Bracers (Type I)");
const chainMail = byName(equipment, "Chain Mail");
const assassinSkin = byName(equipment, "Assassin's Skin");
const alkenstarPhalanx = byName(equipment, "Alkenstar Phalanx");
const crownOfIntellect = byName(equipment, "Crown of Intellect");
const armorPotency = byName(equipment, "Armor Potency (+1)");
const resilient = byName(equipment, "Resilient");
const handwraps = byName(equipment, "Handwraps of Mighty Blows");
const weaponPotency = byName(equipment, "Weapon Potency (+1)");
const striking = byName(equipment, "Striking");
const flaming = byName(equipment, "Flaming");

function fighterDraft(trainedSkills: string[], worn: Equipment[] = []) {
  const draft = emptyCharacterDraft("Items Fighter");
  draft.ancestryId = human.id;
  draft.backgroundId = warrior.id;
  draft.classId = fighter.id;
  draft.keyAbility = "str";
  draft.boosts.ancestry = ["str", "dex"];
  draft.boosts.background = ["str", "con"];
  draft.boosts.free = ["str", "dex", "con", "wis"];
  draft.skills.trained = trainedSkills;
  draft.equipment = worn.map((item) => ({
    itemId: item.id,
    quantity: 1,
    equipped: true,
    invested: item.traits.includes("invested"),
  }));
  return draft;
}

function context(items: Equipment[]): CharacterContext {
  return {
    ancestry: human,
    background: warrior,
    classData: fighter,
    feats: {},
    spells: {},
    equipment: Object.fromEntries(items.map((item) => [item.id, item])),
  };
}

function skillMod(derived: ReturnType<typeof computeCharacter>, id: string): number {
  const skill = derived.skills.find((entry) => entry.id === id);
  if (!skill) throw new Error(`Missing skill ${id}`);
  return skill.mod;
}

describe("curated item effects", () => {
  it("takes the highest item bonus per skill", () => {
    expect(
      mergeEffects([
        { skillItemBonus: { medicine: 1 } },
        { skillItemBonus: { medicine: 2, crafting: 1 } },
      ])
    ).toEqual({ skillItemBonus: { medicine: 2, crafting: 1 } });
  });

  it("keeps curated ids in sync with the current compendium", () => {
    expect(ITEM_EFFECTS[healerGloves.id]).toEqual({ skillItemBonus: { medicine: 1 } });
    expect(ITEM_EFFECTS[greaterHealerGloves.id]).toEqual({ skillItemBonus: { medicine: 2 } });
    expect(ITEM_EFFECTS[demonMask.id]).toEqual({ skillItemBonus: { intimidation: 1 } });
    expect(ITEM_EFFECTS[bandsOfForce.id]).toEqual({
      acItemBonus: 1,
      saveItemBonus: { fortitude: 1, reflex: 1, will: 1 },
      notes: ["Acts as armor with a maximum Dexterity modifier of +5."],
    });
    expect(ITEM_EFFECTS[thirdEye.id]).toEqual({
      perceptionItemBonus: 2,
      apexAbilities: ["wis"],
    });
    for (const item of [beltOfStrength, bracersOfStrength, bracersOfHammers]) {
      expect(ITEM_EFFECTS[item.id]).toMatchObject({
        skillItemBonus: { athletics: 3 },
        apexAbilities: ["str"],
      });
    }
    expect(ITEM_EFFECTS[kinshipAmulet.id]).toMatchObject({ saveItemBonus: { will: 2 } });
    expect(ITEM_EFFECTS[storytellingAmulet.id]).toMatchObject({
      skillItemBonus: { performance: 1 },
    });
    expect(ITEM_EFFECTS[assassinBracers.id]).toMatchObject({
      acItemBonus: 1,
      saveItemBonus: { fortitude: 1, reflex: 1, will: 1 },
    });
    for (const id of Object.keys(ITEM_EFFECTS)) {
      expect(equipment.some((item) => item.id === id)).toBe(true);
    }
  });

  it("labels curated items as partly automated", () => {
    expect(automationForEquipment(healerGloves).level).toBe("partial");
    expect(automationForEquipment(bandsOfForce).level).toBe("partial");
    const animalStaff = equipment.find((item) => item.name === "Animal Staff")!;
    expect(automationForEquipment(animalStaff).level).toBe("partial");
  });

  it("applies staff initiative bonuses while equipped", () => {
    const unblinking = equipment.find((item) => item.name === "Staff of the Unblinking Eye")!;
    expect(ITEM_EFFECTS[unblinking.id]).toMatchObject({ initiativeBonus: 1 });
    const baseline = computeCharacter(fighterDraft([]), context([unblinking]));
    const equipped = computeCharacter(fighterDraft([], [unblinking]), context([unblinking]));
    expect(equipped.initiative).toBe(baseline.initiative + 1);
  });

  it("applies an equipped skill item's bonus to the sheet", () => {
    const baseline = computeCharacter(fighterDraft(["medicine"]), context([healerGloves]));
    const withGloves = computeCharacter(
      fighterDraft(["medicine"], [healerGloves]),
      context([healerGloves])
    );
    expect(skillMod(withGloves, "medicine")).toBe(skillMod(baseline, "medicine") + 1);
  });

  it("ignores unequipped items", () => {
    const draft = fighterDraft(["medicine"]);
    draft.equipment = [{ itemId: healerGloves.id, quantity: 1, equipped: false }];
    const baseline = computeCharacter(fighterDraft(["medicine"]), context([healerGloves]));
    const unequipped = computeCharacter(draft, context([healerGloves]));
    expect(skillMod(unequipped, "medicine")).toBe(skillMod(baseline, "medicine"));
  });

  it("does not apply an invested item before it is invested", () => {
    const draft = fighterDraft(["medicine"]);
    draft.equipment = [{ itemId: healerGloves.id, quantity: 1, equipped: true, invested: false }];
    const baseline = computeCharacter(fighterDraft(["medicine"]), context([healerGloves]));
    const notInvested = computeCharacter(draft, context([healerGloves]));
    expect(skillMod(notInvested, "medicine")).toBe(skillMod(baseline, "medicine"));
    expect(
      notInvested.validation.some((validation) =>
        validation.message.includes("equipped but not invested")
      )
    ).toBe(true);
  });

  it("uses the highest item bonus rather than stacking armor, runes, and worn items", () => {
    const armorDraft = fighterDraft([]);
    armorDraft.equipment = [
      {
        itemId: chainMail.id,
        quantity: 1,
        equipped: true,
        invested: true,
        runes: [armorPotency.id, resilient.id],
      },
    ];
    const armorItems = [chainMail, armorPotency, resilient];
    const armorOnly = computeCharacter(armorDraft, context(armorItems));

    const bothDraft = fighterDraft([]);
    bothDraft.equipment = [
      ...armorDraft.equipment,
      { itemId: greaterBandsOfForce.id, quantity: 1, equipped: true, invested: true },
    ];
    const both = computeCharacter(bothDraft, context([...armorItems, greaterBandsOfForce]));

    // Chain mail with +1 potency is already a +5 item bonus to AC, so the
    // bands' +2 cannot stack on top of it.
    expect(both.ac).toBe(armorOnly.ac);
    // Resilient gives +1 to saves and the greater bands give +2; the higher
    // item bonus wins instead of adding to +3.
    expect(both.saves.fortitude).toBe(armorOnly.saves.fortitude + 1);
  });

  it("applies intrinsic runes from named magic armor without double-counting", () => {
    expect(intrinsicArmorRunes(assassinSkin)).toEqual({ armorPotency: 2, resilient: 2 });
    expect(intrinsicArmorRunes(alkenstarPhalanx)).toEqual({ armorPotency: 2, resilient: 1 });
    for (const [item, potency, resilience] of [
      [assassinSkin, 2, 2],
      [alkenstarPhalanx, 2, 1],
    ] as const) {
      const stripped: Equipment = { ...item, description: "" };
      const baseDraft = fighterDraft([], [stripped]);
      baseDraft.level = item.level;
      const namedDraft = fighterDraft([], [item]);
      namedDraft.level = item.level;
      const base = computeCharacter(baseDraft, context([stripped]));
      const named = computeCharacter(namedDraft, context([item]));
      expect(named.ac).toBe(base.ac + potency);
      expect(named.saves.reflex).toBe(base.saves.reflex + resilience);
    }
    const stripped: Equipment = { ...assassinSkin, description: "" };
    const etchedBaseDraft = fighterDraft([], [stripped]);
    etchedBaseDraft.equipment[0].runes = [armorPotency.id];
    const etchedNamedDraft = fighterDraft([], [assassinSkin]);
    etchedNamedDraft.equipment[0].runes = [armorPotency.id];
    const etchedBase = computeCharacter(etchedBaseDraft, context([stripped, armorPotency]));
    const etchedNamed = computeCharacter(etchedNamedDraft, context([assassinSkin, armorPotency]));
    expect(etchedNamed.ac).toBe(etchedBase.ac + 1);
  });

  it("exposes Bulwark and cover Reflex alternatives", () => {
    const draft = fighterDraft([], [alkenstarPhalanx]);
    draft.level = 14;
    const derived = computeCharacter(draft, context([alkenstarPhalanx]));
    expect(derived.reflexAlternates.vsDamagingEffect).toBe(
      derived.saves.reflex - derived.abilityMods.dex + 3
    );
    const covered = computeCharacter(draft, {
      ...context([alkenstarPhalanx]),
      coverLevel: "greater-cover",
    });
    expect(covered.reflexAlternates.coverBonus).toBe(4);
    expect(covered.reflexAlternates.vsAreaEffect).toBe(covered.saves.reflex + 4);
    expect(covered.reflexAlternates.vsDamagingAreaEffect).toBe(
      covered.reflexAlternates.vsDamagingEffect + 4
    );
    const summary = characterSummary(draft, context([alkenstarPhalanx]));
    expect(summary.reflexAlternates).toEqual(derived.reflexAlternates);
  });

  it("applies Apex Intelligence to trained skills and records the language", () => {
    const unequipped = fighterDraft([]);
    unequipped.level = 18;
    unequipped.equipment = [
      { itemId: crownOfIntellect.id, quantity: 1, equipped: false, invested: true },
    ];
    const base = computeCharacter(unequipped, context([crownOfIntellect]));
    const equipped = fighterDraft([], [crownOfIntellect]);
    equipped.level = 18;
    const apex = computeCharacter(equipped, context([crownOfIntellect]));
    const expectedInt = Math.max(base.abilityMods.int + 1, 4);
    expect(apex.abilityMods.int).toBe(expectedInt);
    expect(requiredExtraSkills(equipped, context([crownOfIntellect]))).toBe(
      requiredExtraSkills(unequipped, context([crownOfIntellect])) +
        (expectedInt - base.abilityMods.int)
    );
    expect(apex.notes.join(" ")).toMatch(/Apex Intelligence.*language/);
  });

  it("applies greater skill items at +2", () => {
    const baseline = computeCharacter(fighterDraft(["medicine"]), context([greaterHealerGloves]));
    const withGloves = computeCharacter(
      fighterDraft(["medicine"], [greaterHealerGloves]),
      context([greaterHealerGloves])
    );
    expect(skillMod(withGloves, "medicine")).toBe(skillMod(baseline, "medicine") + 2);
  });

  it("applies AC and saving-throw item bonuses", () => {
    const baseline = computeCharacter(fighterDraft([]), context([bandsOfForce]));
    const withBands = computeCharacter(fighterDraft([], [bandsOfForce]), context([bandsOfForce]));
    expect(withBands.ac).toBe(baseline.ac + 1);
    for (const save of ["fortitude", "reflex", "will"] as const) {
      expect(withBands.saves[save]).toBe(baseline.saves[save] + 1);
    }
  });

  it("applies a perception item bonus and apex ability increase", () => {
    const baseline = computeCharacter(fighterDraft([]), context([thirdEye]));
    const withAmulet = computeCharacter(fighterDraft([], [thirdEye]), context([thirdEye]));
    const apexWis = Math.max(baseline.abilityMods.wis + 1, 4);
    expect(withAmulet.abilityMods.wis).toBe(apexWis);
    expect(withAmulet.perception).toBe(
      baseline.perception + 2 + (apexWis - baseline.abilityMods.wis)
    );
    expect(withAmulet.initiative).toBe(withAmulet.perception);
  });

  it("applies one apex item's ability increase and warns about extras", () => {
    const baseline = computeCharacter(fighterDraft([]), context([thirdEye, beltOfStrength]));
    const withBoth = computeCharacter(
      fighterDraft([], [thirdEye, beltOfStrength]),
      context([thirdEye, beltOfStrength])
    );
    const expectedWis = Math.max(baseline.abilityMods.wis + 1, 4);
    expect(withBoth.abilityMods.wis).toBe(expectedWis);
    expect(withBoth.abilityMods.str).toBe(baseline.abilityMods.str);
    expect(withBoth.validation.some((issue) => issue.message.includes("Only one apex item"))).toBe(
      true
    );
  });

  it("applies a Strength apex item", () => {
    const baseline = computeCharacter(fighterDraft([]), context([beltOfStrength]));
    const withBelt = computeCharacter(
      fighterDraft([], [beltOfStrength]),
      context([beltOfStrength])
    );
    expect(withBelt.abilityMods.str).toBe(Math.max(baseline.abilityMods.str + 1, 4));
  });

  it("applies handwraps runes to the unarmed strike", () => {
    const draft = fighterDraft([]);
    draft.equipment = [
      {
        itemId: handwraps.id,
        quantity: 1,
        equipped: true,
        invested: true,
        runes: [weaponPotency.id, striking.id, flaming.id],
      },
    ];
    const items = [handwraps, weaponPotency, striking, flaming];
    const baseline = computeCharacter(fighterDraft([]), context([]));
    const applied = computeCharacter(draft, context(items));
    const baselineFist = baseline.attacks.find((attack) => attack.id === "unarmed:fist");
    const fist = applied.attacks.find((attack) => attack.id === "unarmed:fist");
    expect(fist?.attackBonus).toBe((baselineFist?.attackBonus ?? 0) + 1);
    expect(fist?.damageFormula.startsWith("2d4")).toBe(true);
    expect(fist?.extraDamage?.some((damage) => damage.type === "fire")).toBe(true);
    expect(fist?.notes).toContain("Flaming");
  });
});
