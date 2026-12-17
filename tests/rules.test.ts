import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contextForDraft } from "../src/server/compendium";
import {
  animistApparitionLimit,
  animistApparitionSlots,
  animistPreparedSlots,
  animistSlots,
  boundedCasterSlots,
  casterInfo,
  cantripLimitFor,
  cantripPreparedLimitFor,
  automaticBonusProgression,
  characterSummary,
  checkFeatPrerequisite,
  classSituationalDamage,
  computeCharacter,
  divineFontInfo,
  emptyCharacterDraft,
  featAvailability,
  featClassAccess,
  featPrerequisiteStatus,
  featSlotsFor,
  fullCasterSlots,
  grantedTrainedSkills,
  isFontSpell,
  monkUnarmedDamage,
  normalizeCharacterDraft,
  ordinarySpellSlotsFor,
  preparedSlotSplits,
  proficiencyBonus,
  requiredExtraSkills,
  saveUpgradesFrom,
  spellRepertoireLimits,
  spellSlotsFor,
  spellSourceLabel,
  twoHandDamageDie,
  weaponCriticalTraitDamage,
  weaponTraitDamageNotes,
} from "../src/shared/rules";
import type {
  Ancestry,
  Background,
  CharacterContext,
  ClassData,
  Deity,
  Equipment,
  Feat,
  Heritage,
  Spell,
} from "../src/shared/types";

function read<T>(file: string): T[] {
  return JSON.parse(fs.readFileSync(path.resolve("data", "compendium", file), "utf8")) as T[];
}

const ancestries = read<Ancestry>("ancestries.json");
const heritages = read<Heritage>("heritages.json");
const backgrounds = read<Background>("backgrounds.json");
const classes = read<ClassData>("classes.json");
const feats = read<Feat>("feats.json");
const deities = read<Deity>("deities.json");
const equipment = read<Equipment>("equipment.json");
const spells = read<Spell>("spells.json");

function buildCleric() {
  const dwarf = ancestries.find((entry) => entry.name === "Dwarf")!;
  const forge = heritages.find((entry) => entry.name === "Forge Dwarf")!;
  const acolyte = backgrounds.find((entry) => entry.name === "Acolyte")!;
  const cleric = classes.find((entry) => entry.name === "Cleric")!;
  const abadar = deities.find((entry) => entry.name === "Abadar")!;
  const dwarvenWeaponFamiliarity = feats.find(
    (entry) => entry.name === "Dwarven Weapon Familiarity"
  )!;
  const doctrine = cleric.choiceGroups.find((group) => group.tag === "cleric-doctrine")!;
  const warpriest = doctrine.options.find((option) => option.name === "Warpriest")!;
  const guidance = spells.find((entry) => entry.name === "Guidance")!;
  const bless = spells.find((entry) => entry.name === "Bless")!;

  const draft = emptyCharacterDraft("Test Cleric");
  draft.ancestryId = dwarf.id;
  draft.heritageId = forge.id;
  draft.backgroundId = acolyte.id;
  draft.classId = cleric.id;
  draft.deityId = abadar.id;
  draft.keyAbility = "wis";
  draft.boosts.ancestry = ["str"];
  draft.boosts.background = ["wis", "con"];
  draft.boosts.free = ["str", "dex", "con", "wis"];
  draft.skills.trained = ["arcana", "medicine"];
  draft.feats.ancestry["1"] = dwarvenWeaponFamiliarity.id;
  draft.classChoices[doctrine.key] = [warpriest.id];
  draft.spells.tradition = "divine";
  draft.spells.cantrips = [guidance.id];
  draft.spells.known = [bless.id];
  draft.spells.prepared = [bless.id];

  const context: CharacterContext = {
    ancestry: dwarf,
    heritage: forge,
    background: acolyte,
    classData: cleric,
    deity: abadar,
    feats: { [dwarvenWeaponFamiliarity.id]: dwarvenWeaponFamiliarity },
    spells: { [guidance.id]: guidance, [bless.id]: bless },
    equipment: {},
  };
  return { draft, context };
}

describe("PF2e character rules", () => {
  it("builds a level 1 cleric with correct scores and defenses", () => {
    const { draft, context } = buildCleric();
    const derived = computeCharacter(draft, context);
    expect(derived.abilities).toEqual({
      str: 14,
      dex: 12,
      con: 16,
      int: 10,
      wis: 18,
      cha: 8,
    });
    expect(derived.abilityMods).toEqual({ str: 2, dex: 1, con: 3, int: 0, wis: 4, cha: -1 });
    expect(derived.maxHp).toBe(21);
    expect(derived.ac).toBe(14);
    // Warpriest's first doctrine grants expert Fortitude.
    expect(derived.saves).toEqual({ fortitude: 8, reflex: 4, will: 9 });
    expect(derived.perception).toBe(7);
    expect(derived.classDc).toBe(17);
    expect(derived.spellDc).toBe(17);
    expect(derived.spellAttack).toBe(7);
    expect(derived.divineFontSlots).toBe(4);
    expect(derived.divineFontRank).toBe(1);
    expect(derived.validation.filter((issue) => issue.severity === "error")).toEqual([]);
  });

  it("records unresolved builder choices in the character summary", () => {
    const empty = emptyCharacterDraft("Unfinished Hero");
    const emptySummary = characterSummary(empty, { feats: {}, spells: {}, equipment: {} });
    expect(emptySummary.validationErrors).toBeGreaterThan(0);

    const { draft, context } = buildCleric();
    const readySummary = characterSummary(draft, context);
    expect(readySummary.validationErrors).toBe(0);
    expect(readySummary.initiative).toBe(computeCharacter(draft, context).initiative);
    const pendingSummary = characterSummary(
      { ...draft, spells: { ...draft.spells, preparationsPending: true } },
      context
    );
    expect(pendingSummary.spellPreparationsPending).toBe(true);
  });

  it("derives focus and innate spell attack profiles separately", () => {
    const classes = read<ClassData>("classes.json");
    const spellList = read<Spell>("spells.json");
    const monk = classes.find((entry) => entry.name === "Monk")!;
    const wizard = classes.find((entry) => entry.name === "Wizard")!;
    const champion = classes.find((entry) => entry.name === "Champion")!;
    const forceBolt = spellList.find((entry) => entry.name === "Force Bolt")!;
    const light = spellList.find((entry) => entry.name === "Light")!;

    const monkDraft = emptyCharacterDraft("Focus Monk");
    monkDraft.classId = monk.id;
    monkDraft.keyAbility = "wis";
    monkDraft.spells.focus = [forceBolt.id];
    const monkContext = contextForDraft(monkDraft);
    const monkDerived = computeCharacter(monkDraft, monkContext);
    expect(monkDerived.spellDc).toBeNull();
    expect(monkDerived.focusSpellDc).toBe(13 + monkDerived.abilityMods.wis);
    expect(monkDerived.focusSpellAttack).toBe(3 + monkDerived.abilityMods.wis);

    const wizardDraft = emptyCharacterDraft("Innate Wizard");
    wizardDraft.classId = wizard.id;
    wizardDraft.keyAbility = "int";
    wizardDraft.spells.innate = [light.id];
    const wizardContext = contextForDraft(wizardDraft);
    const wizardDerived = computeCharacter(wizardDraft, wizardContext);
    expect(wizardDerived.innateSpellDc).toBe(13 + wizardDerived.abilityMods.cha);
    expect(wizardDerived.innateSpellAttack).toBe(3 + wizardDerived.abilityMods.cha);
    expect(wizardDerived.spellDc).not.toBe(wizardDerived.innateSpellDc);

    const championDraft = emptyCharacterDraft("Focus Champion");
    championDraft.classId = champion.id;
    championDraft.keyAbility = "str";
    const championContext = contextForDraft(championDraft);
    const championDerived = computeCharacter(championDraft, championContext);
    expect(championDerived.spellSlots).toBeNull();
    expect(
      checkFeatPrerequisite(
        "You have a spellcasting class feature",
        championDraft,
        championContext,
        championDerived
      )
    ).toBe("unmet");
    expect(
      checkFeatPrerequisite(
        "You have a spellcasting class feature",
        wizardDraft,
        wizardContext,
        wizardDerived
      )
    ).toBe("met");
  });

  it("uses the best spellcasting proficiency for innate spells and applies prone to spell attacks", () => {
    const sorcerer = classes.find((entry) => entry.name === "Sorcerer")!;
    const light = spells.find((entry) => entry.name === "Light")!;
    const forceBolt = spells.find((entry) => entry.name === "Force Bolt")!;
    const draft = emptyCharacterDraft("Innate Sorcerer");
    draft.classId = sorcerer.id;
    draft.keyAbility = "cha";
    draft.level = 7;
    draft.spells.innate = [light.id];
    draft.spells.focus = [forceBolt.id];
    const context = contextForDraft(draft);
    const derived = computeCharacter(draft, context);
    // Sorcerers have expert spellcasting at 7th, which is better than the
    // innate trained/expert-at-12 progression.
    expect(derived.innateSpellDc).toBe(10 + proficiencyBonus(2, 7) + derived.abilityMods.cha);
    expect(derived.innateSpellAttack).toBe(proficiencyBonus(2, 7) + derived.abilityMods.cha);
    expect(derived.spellDc).toBe(derived.innateSpellDc);

    draft.play.conditions = [{ name: "Prone", value: null, duration: null }];
    const prone = computeCharacter(draft, context);
    expect(prone.spellAttack).toBe((derived.spellAttack ?? 0) - 2);
    expect(prone.innateSpellAttack).toBe((derived.innateSpellAttack ?? 0) - 2);
    expect(prone.focusSpellAttack).toBe((derived.focusSpellAttack ?? 0) - 2);
  });

  it("applies heavy-armor, Monk speed, Fighter initiative, and ABP apex rules", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const champion = classes.find((entry) => entry.name === "Champion")!;
    const commander = classes.find((entry) => entry.name === "Commander")!;
    const monk = classes.find((entry) => entry.name === "Monk")!;
    const fullPlate = equipment.find((entry) => entry.name === "Full Plate")!;
    const belt = equipment.find((entry) => entry.name === "Belt of Giant Strength")!;

    for (const [classData, level] of [
      [fighter, 17],
      [champion, 13],
      [commander, 17],
    ] as const) {
      const draft = emptyCharacterDraft(`Heavy ${classData.name}`);
      draft.classId = classData.id;
      draft.keyAbility = "str";
      draft.level = level;
      draft.equipment = [{ itemId: fullPlate.id, quantity: 1, equipped: true }];
      const derived = computeCharacter(draft, contextForDraft(draft));
      expect(derived.prof.defenses.heavy).toBe(3);
    }

    const monkDraft = emptyCharacterDraft("Fast Monk");
    monkDraft.classId = monk.id;
    monkDraft.keyAbility = "dex";
    for (const [level, expected] of [
      [3, 35],
      [7, 40],
      [11, 45],
      [15, 50],
      [19, 55],
    ] as const) {
      monkDraft.level = level;
      expect(computeCharacter(monkDraft, contextForDraft(monkDraft)).speed).toBe(expected);
    }

    const surveyor = emptyCharacterDraft("Surveyor");
    surveyor.classId = fighter.id;
    surveyor.keyAbility = "str";
    surveyor.level = 7;
    const surveyorDerived = computeCharacter(surveyor, contextForDraft(surveyor));
    expect(surveyorDerived.initiative - surveyorDerived.perception).toBe(2);

    const abpDraft = emptyCharacterDraft("ABP Apex");
    abpDraft.classId = fighter.id;
    abpDraft.keyAbility = "str";
    abpDraft.level = 17;
    abpDraft.abpApex = "int";
    abpDraft.equipment = [{ itemId: belt.id, quantity: 1, equipped: true, invested: true }];
    const withoutBelt = computeCharacter(
      { ...abpDraft, equipment: [] },
      { ...contextForDraft(abpDraft), automaticBonusProgression: true }
    );
    const withBelt = computeCharacter(abpDraft, {
      ...contextForDraft(abpDraft),
      automaticBonusProgression: true,
    });
    expect(withBelt.abilityMods.str).toBe(withoutBelt.abilityMods.str);
  });

  it("removes an Arcane Thesis grant when Runelord suppresses the thesis group", () => {
    const wizard = classes.find((entry) => entry.name === "Wizard")!;
    const schoolGroup = wizard.choiceGroups.find((group) => group.tag === "wizard-arcane-school")!;
    const thesisGroup = wizard.choiceGroups.find((group) => group.tag === "wizard-arcane-thesis")!;
    const runelord = schoolGroup.options.find((option) => option.name === "Runelord")!;
    const familiarThesis = thesisGroup.options.find(
      (option) => option.name === "Improved Familiar Attunement"
    )!;
    const draft = emptyCharacterDraft("Runelord");
    draft.classId = wizard.id;
    draft.keyAbility = "int";
    draft.classChoices[schoolGroup.key] = [runelord.id];
    draft.classChoices[thesisGroup.key] = [familiarThesis.id];
    const derived = computeCharacter(draft, contextForDraft(draft));
    expect(derived.features.map((feature) => feature.name)).not.toContain(
      "Improved Familiar Attunement"
    );
    expect(derived.grantedFeats.map((feat) => feat.name)).not.toContain("Familiar");
  });

  it("reduces max HP and caps current HP for drained", () => {
    const { draft, context } = buildCleric();
    draft.level = 5;
    const baseline = computeCharacter(draft, context);
    draft.play.conditions = [{ name: "Drained", value: 2, duration: null }];
    const drained = computeCharacter(draft, context);
    expect(drained.maxHp).toBe(baseline.maxHp - 10);
    draft.play.hp = drained.maxHp + 20;
    expect(computeCharacter(draft, context).currentHp).toBe(drained.maxHp);
  });

  it("advances monk and ranger focus proficiency at 9th and 17th level", () => {
    const monk = classes.find((entry) => entry.name === "Monk")!;
    const ranger = classes.find((entry) => entry.name === "Ranger")!;
    const forceBolt = spells.find((entry) => entry.name === "Force Bolt")!;

    const monkDraft = emptyCharacterDraft("Focus Monk 9");
    monkDraft.classId = monk.id;
    monkDraft.keyAbility = "wis";
    monkDraft.level = 9;
    monkDraft.spells.focus = [forceBolt.id];
    const monkDerived = computeCharacter(monkDraft, contextForDraft(monkDraft));
    expect(monkDerived.focusSpellAttack).toBe(proficiencyBonus(2, 9) + monkDerived.abilityMods.wis);

    monkDraft.level = 17;
    const legend = computeCharacter(monkDraft, contextForDraft(monkDraft));
    expect(legend.focusSpellAttack).toBe(proficiencyBonus(3, 17) + legend.abilityMods.wis);

    const rangerDraft = emptyCharacterDraft("Focus Ranger 9");
    rangerDraft.classId = ranger.id;
    rangerDraft.keyAbility = "dex";
    rangerDraft.level = 9;
    rangerDraft.spells.focus = [forceBolt.id];
    const rangerDerived = computeCharacter(rangerDraft, contextForDraft(rangerDraft));
    expect(rangerDerived.focusSpellAttack).toBe(
      proficiencyBonus(2, 9) + rangerDerived.abilityMods.wis
    );
  });

  it("treats archetype spell slots as a spellcasting class feature", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const draft = emptyCharacterDraft("Dedicated Fighter");
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.level = 4;
    draft.feats.class["2"] = "feat:oQ6EZRFXbHWCx08C";
    draft.feats.class["4"] = "feat:SHUfHzElHZPXJFiP";
    const context = contextForDraft(draft);
    const derived = computeCharacter(draft, context);
    expect(derived.multiclassCaster?.spellSlots.some((count) => count > 0)).toBe(true);
    expect(
      checkFeatPrerequisite("You have a spellcasting class feature", draft, context, derived)
    ).toBe("met");
    expect(
      checkFeatPrerequisite("Ability to cast spells from spell slots", draft, context, derived)
    ).toBe("met");
  });

  it("blocks class feats that belong to another class", () => {
    const reachSpell = read<Feat>("feats.json").find((feat) => feat.name === "Reach Spell")!;
    const classes = read<ClassData>("classes.json");
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const wizard = classes.find((entry) => entry.name === "Wizard")!;
    const context = {
      feats: { [reachSpell.id]: reachSpell },
      spells: {},
      equipment: {},
      classData: fighter,
    };
    expect(featClassAccess(reachSpell, context).allowed).toBe(false);
    expect(featClassAccess(reachSpell, { ...context, classData: wizard }).allowed).toBe(true);

    const draft = emptyCharacterDraft("Illegal Fighter");
    draft.classId = fighter.id;
    draft.feats.class["1"] = reachSpell.id;
    const derived = computeCharacter(draft, context);
    expect(
      derived.validation.some((issue) => issue.message.includes("not available to Fighter"))
    ).toBe(true);
  });

  it("grants free archetype feat slots and applies the chosen archetype feat", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const acrobat = feats.find((entry) => entry.name === "Acrobat Dedication")!;
    const powerAttack = feats.find(
      (entry) => entry.name === "Agile Shield Grip" && entry.category === "class"
    )!;
    expect(acrobat.traits).toContain("archetype");

    const slots = featSlotsFor(fighter, 4, true).filter((slot) => slot.freeArchetype);
    expect(slots).toEqual([
      { category: "class", level: 2, freeArchetype: true },
      { category: "class", level: 4, freeArchetype: true },
    ]);

    const draft = emptyCharacterDraft("Free Archetype Hero");
    draft.classId = fighter.id;
    draft.level = 2;
    draft.feats.freeArchetype["2"] = acrobat.id;
    const context: CharacterContext = {
      classData: fighter,
      feats: { [acrobat.id]: acrobat, [powerAttack.id]: powerAttack },
      spells: {},
      equipment: {},
      freeArchetype: true,
    };
    const selected = computeCharacter(draft, context);
    expect(selected.selectedFeats.some((feat) => feat.id === acrobat.id)).toBe(true);
    expect(
      selected.validation.some((issue) => issue.message.includes("not an archetype feat"))
    ).toBe(false);

    const missing = structuredClone(draft);
    delete missing.feats.freeArchetype["2"];
    const missingDerived = computeCharacter(missing, context);
    expect(
      missingDerived.validation.some(
        (issue) =>
          issue.message === "Choose a free archetype feat for level 2." &&
          issue.severity === "warning"
      )
    ).toBe(true);

    const invalid = structuredClone(draft);
    invalid.feats.freeArchetype["2"] = powerAttack.id;
    const invalidDerived = computeCharacter(invalid, context);
    expect(
      invalidDerived.validation.some((issue) => issue.message.includes("is not an archetype feat"))
    ).toBe(true);
  });

  it("applies Automatic Bonus Progression potency without stacking runes", () => {
    expect(automaticBonusProgression(1)).toMatchObject({
      attack: 0,
      damageDice: 1,
      defense: 0,
      saves: 0,
      perception: 0,
      skill: 0,
      skillSlots: [],
    });
    expect(automaticBonusProgression(12)).toMatchObject({
      attack: 2,
      damageDice: 3,
      defense: 2,
      saves: 1,
      perception: 1,
      skill: 2,
      skillSlots: [2, 1],
    });
    expect(automaticBonusProgression(19)).toMatchObject({
      attack: 3,
      damageDice: 4,
      defense: 3,
      saves: 2,
      perception: 3,
      skill: 3,
      skillSlots: [3, 2, 2, 1, 1],
    });

    const { draft, context } = buildCleric();
    draft.level = 12;
    draft.abpSkills = ["medicine", "religion"];
    const longsword = equipment.find((entry) => entry.name === "Longsword")!;
    const chainMail = equipment.find((entry) => entry.name === "Chain Mail")!;
    draft.equipment = [
      { itemId: longsword.id, quantity: 1, equipped: true },
      { itemId: chainMail.id, quantity: 1, equipped: true },
    ];
    const gearContext = {
      ...context,
      equipment: {
        ...context.equipment,
        [longsword.id]: longsword,
        [chainMail.id]: chainMail,
      },
    };
    const base = computeCharacter(draft, gearContext);
    const progressed = computeCharacter(draft, {
      ...gearContext,
      automaticBonusProgression: true,
    });
    expect(progressed.ac - base.ac).toBe(2);
    expect(progressed.saves.fortitude - base.saves.fortitude).toBe(1);
    expect(progressed.perception - base.perception).toBe(1);
    expect(
      (progressed.attacks.find((attack) => attack.name === "Longsword")?.attackBonus ?? 0) -
        (base.attacks.find((attack) => attack.name === "Longsword")?.attackBonus ?? 0)
    ).toBe(2);
    expect(progressed.attacks.find((attack) => attack.name === "Longsword")?.damageFormula).toMatch(
      /^3d8/
    );
    expect(
      (progressed.skills.find((skill) => skill.id === "medicine")?.mod ?? 0) -
        (base.skills.find((skill) => skill.id === "medicine")?.mod ?? 0)
    ).toBe(2);
    expect(
      (progressed.skills.find((skill) => skill.id === "religion")?.mod ?? 0) -
        (base.skills.find((skill) => skill.id === "religion")?.mod ?? 0)
    ).toBe(1);

    const stronger = structuredClone(draft);
    stronger.equipment[0].runes = ["item:rvItjGQaYT7Luwtm", "item:woxl2FrrgAcJDu0t"];
    stronger.equipment[1].runes = ["item:6ELjUFY0sEJ7nZlZ", "item:WKcvvaZ0LxwYreb7"];
    const withStrongerRunes = computeCharacter(stronger, {
      ...gearContext,
      automaticBonusProgression: true,
    });
    expect(withStrongerRunes.attacks.find((attack) => attack.name === "Longsword")).toMatchObject({
      attackBonus: progressed.attacks.find((attack) => attack.name === "Longsword")?.attackBonus,
      damageFormula: progressed.attacks.find((attack) => attack.name === "Longsword")
        ?.damageFormula,
    });
    expect(withStrongerRunes.ac).toBe(progressed.ac);
    expect(withStrongerRunes.saves).toEqual(progressed.saves);

    draft.level = 17;
    draft.abpApex = "str";
    const apexBase = computeCharacter(draft, gearContext);
    const apex = computeCharacter(draft, {
      ...gearContext,
      automaticBonusProgression: true,
    });
    // Str starts below 18, so the apex raises it to 18 instead of merely +2.
    expect(apexBase.abilities.str).toBeLessThan(18);
    expect(apex.abilities.str).toBe(18);
    expect(apex.validation.some((issue) => issue.message.includes("17th-level apex"))).toBe(false);
  });

  it("trains background, class, and deity skills", () => {
    const { draft, context } = buildCleric();
    const derived = computeCharacter(draft, context);
    const byName = Object.fromEntries(derived.skills.map((skill) => [skill.id, skill]));
    expect(byName.arcana.mod).toBe(3);
    expect(byName.medicine.mod).toBe(7); // Wis +4, trained at level 1
    expect(byName.religion.mod).toBe(7);
    expect(byName.society.mod).toBe(3);
    expect(derived.lore[0].name).toBe("Scribing Lore");
    expect(derived.grantedFeats[0].name).toBe("Student of the Canon");
  });

  it("computes fists and adds level boosts", () => {
    const { draft, context } = buildCleric();
    draft.level = 5;
    draft.boosts.levels["5"] = ["str", "dex", "con", "wis"];
    const derived = computeCharacter(draft, context);
    expect(derived.abilities.str).toBe(16);
    // Wisdom starts at 18. A boost at 5th level is a partial boost (+1) while
    // the modifier is already +4, so it becomes 19, not 20.
    expect(derived.abilities.wis).toBe(19);
    expect(fullCasterSlots(5)).toEqual([3, 3, 2]);
    // Cleric: 3/3/2 base plus 5 divine font slots at the highest rank.
    expect(derived.spellSlots).toEqual([3, 3, 7]);
    expect(derived.divineFontSlots).toBe(5);
    expect(derived.divineFontRank).toBe(3);
    expect(derived.attacks.find((attack) => attack.name === "Fist")?.attackBonus).toBe(10);
  });

  it("forbids a background free boost from repeating a fixed boost", () => {
    const bookish = backgrounds.find((entry) => entry.name === "Bookish Providence")!;
    const wizard = classes.find((entry) => entry.name === "Wizard")!;
    const draft = emptyCharacterDraft("Bookish Wizard");
    draft.backgroundId = bookish.id;
    draft.classId = wizard.id;
    draft.keyAbility = "int";
    draft.boosts.background = ["int", "dex"];
    const derived = computeCharacter(draft, {
      background: bookish,
      classData: wizard,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(
      derived.validation.some((issue) =>
        issue.message.includes("isn't already boosted by your background")
      )
    ).toBe(true);
  });

  it("normalizes partial drafts safely", () => {
    const draft = normalizeCharacterDraft(
      {
        name: "Half-Built",
        level: 99,
        boosts: { free: ["str", "str", "dex"] },
        equipment: [{ itemId: "item:x", quantity: -1 }],
        details: { notes: "Hello" },
      },
      "Fallback"
    );
    expect(draft.level).toBe(20);
    expect(draft.name).toBe("Half-Built");
    expect(draft.boosts.free).toHaveLength(4);
    expect(draft.equipment[0].quantity).toBe(1);
    expect(draft.details.notes).toBe("Hello");
  });

  it("normalizes item use counters and invested flags", () => {
    const draft = normalizeCharacterDraft({
      name: "Item Tracker",
      equipment: [
        {
          itemId: "item:wand",
          quantity: 1,
          equipped: true,
          invested: true,
          usesUsed: 7,
          usesMax: 1,
        },
        { itemId: "item:rope", quantity: 2, equipped: false, usesUsed: -3 },
      ],
    });
    expect(draft.equipment[0]).toMatchObject({
      itemId: "item:wand",
      invested: true,
      usesUsed: 7,
      usesMax: 1,
    });
    expect(draft.equipment[1].usesUsed).toBe(0);
  });

  it("warns when more than ten items are invested", () => {
    const draft = emptyCharacterDraft("Over-Invested");
    draft.equipment = Array.from({ length: 11 }, (_, index) => ({
      itemId: `item:invested-${index}`,
      quantity: 1,
      equipped: true,
      invested: true,
    }));
    const derived = computeCharacter(draft, { feats: {}, spells: {}, equipment: {} });
    expect(derived.validation.some((issue) => issue.message.includes("Invested 11 items"))).toBe(
      true
    );
  });

  it("counts an invested stack as one item against the limit", () => {
    const draft = emptyCharacterDraft("Stacked");
    draft.equipment = [
      { itemId: "item:rations", quantity: 25, equipped: true, invested: true },
      { itemId: "item:ring", quantity: 1, equipped: true, invested: true },
    ];
    const derived = computeCharacter(draft, { feats: {}, spells: {}, equipment: {} });
    expect(derived.validation.some((issue) => issue.message.includes("Invested "))).toBe(false);
  });

  it("normalizes free class grant choices safely", () => {
    expect(emptyCharacterDraft("Defaults").grantChoices).toEqual({});
    const draft = normalizeCharacterDraft({
      name: "Chooser",
      grantChoices: { "grant:sorcerer-element": ["fire", 7], "grant:cleric-domain": "bad" },
    });
    expect(draft.grantChoices["grant:sorcerer-element"]).toEqual(["fire"]);
    expect(draft.grantChoices["grant:cleric-domain"]).toEqual([]);
  });

  it("normalizes ritual primary-check overrides", () => {
    const draft = normalizeCharacterDraft({
      name: "Ritualist",
      spells: {
        ritualSkills: {
          "spell:a": "religion",
          "spell:b": 7,
          "spell:c": "  occultism  ",
        },
      },
    });
    expect(draft.spells.ritualSkills).toEqual({
      "spell:a": "religion",
      "spell:c": "occultism",
    });
  });

  it("labels prepared spell sources by class", () => {
    const byName = (name: string) => classes.find((entry) => entry.name === name)!;
    expect(spellSourceLabel(byName("Wizard"))).toBe("spellbook");
    expect(spellSourceLabel(byName("Magus"))).toBe("spellbook");
    expect(spellSourceLabel(byName("Witch"))).toBe("familiar");
    expect(spellSourceLabel(byName("Necromancer"))).toBe("dirge");
    expect(spellSourceLabel(byName("Cleric"))).toBe("spell list");
    expect(spellSourceLabel(byName("Druid"))).toBe("spell list");
    expect(spellSourceLabel(byName("Animist"))).toBe("spell list");
    expect(spellSourceLabel(byName("Sorcerer"))).toBe("repertoire");
    expect(spellSourceLabel(byName("Champion"))).toBe("focus spells");
    expect(spellSourceLabel(byName("Fighter"))).toBe("spells");
    expect(spellSourceLabel(null)).toBe("spells");
  });

  it("derives Evasion and Juggernaut save upgrades from feature names", () => {
    expect(saveUpgradesFrom(["Evasion"])).toEqual({
      fortitude: false,
      reflex: true,
      will: false,
    });
    expect(saveUpgradesFrom(["Juggernaut", "Toughness"])).toEqual({
      fortitude: true,
      reflex: false,
      will: false,
    });
    expect(saveUpgradesFrom(["Improved Evasion", "Greater Juggernaut"])).toEqual({
      fortitude: true,
      reflex: true,
      will: false,
    });
    expect(saveUpgradesFrom(["Shield Block"])).toEqual({
      fortitude: false,
      reflex: false,
      will: false,
    });
  });

  it("normalizes character condition values and durations", () => {
    const draft = normalizeCharacterDraft(
      {
        name: "Condition Test",
        play: { conditions: [{ name: "Frightened", value: 2, duration: 3 }] },
      },
      "Fallback"
    );
    expect(draft.play.conditions[0]).toEqual({ name: "Frightened", value: 2, duration: 3 });
  });

  it("normalizes ritual, innate, and innate-use fields", () => {
    const draft = normalizeCharacterDraft({
      name: "Ritualist",
      spells: {
        rituals: ["spell:a", "spell:a", 7],
        innate: ["spell:b", "spell:b"],
        innateUsed: { "spell:b": 2.9, "spell:c": -1, bad: "x" },
        innateMax: { "spell:b": 2.9, "spell:c": 0, bad: "x" },
      },
    });
    expect(draft.spells.rituals).toEqual(["spell:a"]);
    expect(draft.spells.innate).toEqual(["spell:b"]);
    expect(draft.spells.innateUsed).toEqual({ "spell:b": 2, "spell:c": 0 });
    expect(draft.spells.innateMax).toEqual({ "spell:b": 2, "spell:c": 0 });
  });

  it("normalizes the daily-preparation pending flag", () => {
    expect(emptyCharacterDraft("Defaults").spells.preparationsPending).toBe(false);
    const draft = normalizeCharacterDraft(
      { name: "Prepared", spells: { preparationsPending: true } },
      "Fallback"
    );
    expect(draft.spells.preparationsPending).toBe(true);
    const cleared = normalizeCharacterDraft(
      { name: "Prepared", spells: { preparationsPending: "yes" } },
      "Fallback"
    );
    expect(cleared.spells.preparationsPending).toBe(false);
  });

  it("normalizes fast healing and regeneration play fields", () => {
    const defaults = emptyCharacterDraft("Defaults");
    expect(defaults.play.fastHealing).toBe(0);
    expect(defaults.play.fastHealingActive).toBe(true);
    expect(defaults.play.regeneration).toBe(0);
    expect(defaults.play.regenerationDeactivatedBy).toEqual([]);

    const draft = normalizeCharacterDraft(
      {
        name: "Regenerator",
        play: {
          fastHealing: "4.8",
          fastHealingActive: false,
          fastHealingNote: "  while below half HP ",
          regeneration: 9999,
          regenerationDeactivatedBy: ["Fire Damage", "acid", "fire"],
        },
      },
      "Fallback"
    );
    expect(draft.play.fastHealing).toBe(5);
    expect(draft.play.fastHealingActive).toBe(false);
    expect(draft.play.fastHealingNote).toBe("while below half HP");
    expect(draft.play.regeneration).toBe(1000);
    expect(draft.play.regenerationActive).toBe(true);
    expect(draft.play.regenerationDeactivatedBy).toEqual(["fire", "acid"]);
  });

  it("normalizes recovery immunity fields and keeps them out of unrelated drafts", () => {
    const defaults = emptyCharacterDraft("Defaults");
    expect(defaults.play.treatWoundsImmune).toBe(false);
    expect(defaults.play.battleMedicineImmunities).toEqual([]);

    const draft = normalizeCharacterDraft({
      name: "Recovering",
      play: {
        treatWoundsImmune: true,
        battleMedicineImmunities: [
          { healerId: "char_a", expiresAt: 1000 },
          { healerId: "char_a", expiresAt: 2000 },
          { healerId: 7, expiresAt: 3000 },
          { healerId: "char_b", expiresAt: Number.NaN },
          { healerId: "char_b", expiresAt: 4000 },
        ],
      },
    });
    expect(draft.play.treatWoundsImmune).toBe(true);
    expect(draft.play.battleMedicineImmunities).toEqual([
      { healerId: "char_a", expiresAt: 2000 },
      { healerId: "char_b", expiresAt: 4000 },
    ]);

    const legacy = normalizeCharacterDraft({
      name: "Legacy Recovering",
      play: {
        battleMedicineImmuneBy: ["char_a", "char_a", 7, "", "char_b"],
      },
    });
    expect(legacy.play.battleMedicineImmunities.map((entry) => entry.healerId)).toEqual([
      "char_a",
      "char_b",
    ]);
    expect(
      legacy.play.battleMedicineImmunities.every((entry) => entry.expiresAt > Date.now())
    ).toBe(true);
  });

  it("preserves companion bestiary links when normalizing", () => {
    const draft = normalizeCharacterDraft(
      {
        name: "Beastmaster",
        companions: [
          {
            id: "comp_wolf",
            name: "Wolf",
            kind: "animal",
            level: 1,
            hpCurrent: 10,
            hpMax: 10,
            ac: 15,
            monsterId: "monster:wolf",
            notes: "Jaws +6",
          },
        ],
      },
      "Fallback"
    );
    expect(draft.companions[0].monsterId).toBe("monster:wolf");
    expect(draft.companions[0].name).toBe("Wolf");
  });

  it("uses partial boosts at 5th, 10th, 15th, and 20th level", () => {
    const { draft, context } = buildCleric();
    draft.level = 10;
    draft.boosts.levels["5"] = ["wis", "str", "dex", "con"];
    draft.boosts.levels["10"] = ["wis", "str", "dex", "con"];
    expect(computeCharacter(draft, context).abilities.wis).toBe(20);

    draft.level = 15;
    draft.boosts.levels["15"] = ["wis", "str", "dex", "con"];
    expect(computeCharacter(draft, context).abilities.wis).toBe(21);

    draft.level = 20;
    draft.boosts.levels["20"] = ["wis", "str", "dex", "con"];
    expect(computeCharacter(draft, context).abilities.wis).toBe(22);
  });

  it("waives armor check and speed penalties when Strength meets the requirement", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const chainMail = equipment.find((entry) => entry.name === "Chain Mail")!;

    const build = (strong: boolean) => {
      const draft = emptyCharacterDraft("Armored Fighter");
      draft.ancestryId = human.id;
      draft.classId = fighter.id;
      draft.keyAbility = "str";
      draft.boosts.ancestry = strong ? ["str", "dex"] : ["dex", "con"];
      draft.boosts.free = strong ? ["str", "dex", "con", "wis"] : ["dex", "con", "wis", "cha"];
      draft.skills.trained = ["athletics"];
      draft.equipment = [{ itemId: chainMail.id, quantity: 1, equipped: true }];
      const context: CharacterContext = {
        ancestry: human,
        classData: fighter,
        feats: {},
        spells: {},
        equipment: { [chainMail.id]: chainMail },
      };
      return computeCharacter(draft, context);
    };

    const strong = build(true);
    expect(strong.abilities.str).toBe(16);
    expect(strong.speed).toBe(25);
    expect(strong.skills.find((skill) => skill.id === "athletics")?.mod).toBe(6);

    const weak = build(false);
    expect(weak.abilities.str).toBe(12);
    expect(weak.speed).toBe(20);
    // Chain Mail is flexible: Acrobatics and Athletics ignore its check
    // penalty, while noisy still penalizes Stealth.
    expect(weak.skills.find((skill) => skill.id === "athletics")?.mod).toBe(4);
    expect(weak.skills.find((skill) => skill.id === "stealth")?.mod).toBe(
      Math.floor((weak.abilities.dex - 10) / 2) - 2
    );
  });

  it("uses Intelligence for a magus's spell DC and attack", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const magus = classes.find((entry) => entry.name === "Magus")!;
    const scion = backgrounds.find((entry) => entry.name === "Academic Scion")!;

    const draft = emptyCharacterDraft("Test Magus");
    draft.ancestryId = human.id;
    draft.backgroundId = scion.id;
    draft.classId = magus.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["int", "dex"];
    draft.boosts.background = ["int", "wis"];
    draft.boosts.free = ["int", "dex", "con", "wis"];

    const context: CharacterContext = {
      ancestry: human,
      background: scion,
      classData: magus,
      feats: {},
      spells: {},
      equipment: {},
    };
    const derived = computeCharacter(draft, context);
    expect(casterInfo(magus).spellAbility).toBe("int");
    expect(derived.abilities.int).toBe(16);
    expect(derived.spellDc).toBe(16);
    expect(derived.spellAttack).toBe(6);
  });

  it("treats champions as Charisma-based focus casters", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const champion = classes.find((entry) => entry.name === "Champion")!;
    const blessed = backgrounds.find((entry) => entry.name === "Blessed")!;
    const abadar = deities.find((entry) => entry.name === "Abadar")!;

    const draft = emptyCharacterDraft("Test Champion");
    draft.ancestryId = human.id;
    draft.backgroundId = blessed.id;
    draft.classId = champion.id;
    draft.deityId = abadar.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["cha", "con"];
    draft.boosts.background = ["cha", "int"];
    draft.boosts.free = ["cha", "con", "wis", "dex"];

    const context: CharacterContext = {
      ancestry: human,
      background: blessed,
      classData: champion,
      deity: abadar,
      feats: {},
      spells: {},
      equipment: {},
    };
    const derived = computeCharacter(draft, context);
    expect(casterInfo(champion).progression).toBe("focus");
    expect(casterInfo(champion).spellAbility).toBe("cha");
    expect(derived.abilities.cha).toBe(16);
    expect(derived.spellDc).toBe(16);
    expect(derived.spellSlots).toBeNull();
    expect(derived.spellSlotsNote).toContain("Focus spells");
  });

  it("grants deity, subclass, and background skill choices", () => {
    const { draft, context } = buildCleric();
    expect(grantedTrainedSkills(draft, context).has("society")).toBe(true); // Abadar

    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const racket = rogue.choiceGroups.find((group) => group.tag === "rogue-racket")!;
    const thief = racket.options.find((option) => option.name === "Thief")!;
    const rogueDraft = emptyCharacterDraft("Test Rogue");
    rogueDraft.classId = rogue.id;
    rogueDraft.classChoices[racket.key] = [thief.id];
    const rogueSkills = grantedTrainedSkills(rogueDraft, {
      classData: rogue,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(rogueSkills.has("stealth")).toBe(true);
    expect(rogueSkills.has("thievery")).toBe(true);

    const druid = classes.find((entry) => entry.name === "Druid")!;
    const order = druid.choiceGroups.find((group) => group.tag === "druid-order")!;
    const animal = order.options.find((option) => option.name === "Animal Order")!;
    const druidDraft = emptyCharacterDraft("Test Druid");
    druidDraft.classId = druid.id;
    druidDraft.classChoices[order.key] = [animal.id];
    const druidSkills = grantedTrainedSkills(druidDraft, {
      classData: druid,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(druidSkills.has("athletics")).toBe(true);

    const hermit = backgrounds.find((entry) => entry.name === "Hermit")!;
    const backgroundDraft = emptyCharacterDraft("Test Hermit");
    backgroundDraft.backgroundId = hermit.id;
    backgroundDraft.skills.background = ["nature"];
    const backgroundSkills = grantedTrainedSkills(backgroundDraft, {
      background: hermit,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(backgroundSkills.has("nature")).toBe(true);

    const shelyn = deities.find((entry) => entry.name === "Shelyn")!;
    const deityDraft = emptyCharacterDraft("Test Shelyn");
    deityDraft.deityId = shelyn.id;
    deityDraft.deitySkill = "performance";
    const deitySkills = grantedTrainedSkills(deityDraft, {
      deity: shelyn,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(deitySkills.has("performance")).toBe(true);
  });

  it("lets a skill increase train an untrained skill", () => {
    const { draft, context } = buildCleric();
    draft.level = 3;
    draft.skills.increases["3"] = "athletics";
    const derived = computeCharacter(draft, context);
    expect(derived.skills.find((skill) => skill.id === "athletics")?.rank).toBe(1);
    expect(derived.validation.some((issue) => issue.message.includes("already trained"))).toBe(
      false
    );
  });

  it("allows a Rogue's 2nd-level skill increase to reach expert", () => {
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const draft = emptyCharacterDraft("Skill Test");
    draft.level = 2;
    draft.classId = rogue.id;
    draft.skills.increases["2"] = "stealth";
    const derived = computeCharacter(draft, contextForDraft(draft));
    expect(
      derived.validation.some((issue) => issue.message.includes("proficiency rank allowed"))
    ).toBe(false);
  });

  it("grants an extra trained skill when a milestone Intelligence boost raises the modifier", () => {
    const { draft, context } = buildCleric();
    const before = requiredExtraSkills({ ...draft, level: 4 }, context);
    draft.level = 5;
    draft.boosts.levels["5"] = ["int", "str", "dex", "con"];
    expect(requiredExtraSkills(draft, context)).toBe(before + 1);
  });

  it("accepts dual general/skill feats such as Pickpocket in a general slot", () => {
    const { draft, context } = buildCleric();
    draft.level = 3;
    draft.feats.general["3"] = "feat:jDdOqFmZLwE4dblQ";
    const derived = computeCharacter(draft, context);
    expect(
      derived.validation.some((issue) => issue.message.includes("cannot fill a general feat slot"))
    ).toBe(false);
  });

  it("uses the bounded and focus slot tables", () => {
    expect(boundedCasterSlots(1)).toEqual([1]);
    expect(boundedCasterSlots(2)).toEqual([2]);
    expect(boundedCasterSlots(3)).toEqual([2, 1]);
    expect(boundedCasterSlots(4)).toEqual([2, 2]);
    expect(boundedCasterSlots(7)).toEqual([2, 2, 2, 1]);
    expect(spellSlotsFor(7, "bounded")).toEqual([2, 2, 2, 1]);
    expect(spellSlotsFor(1, "focus")).toBeNull();
    expect(animistSlots(1)).toEqual([2]);
    expect(animistSlots(3)).toEqual([3, 2]);
    expect(animistSlots(10)).toEqual([4, 4, 4, 3, 3]);
    expect(animistSlots(15)).toEqual([4, 4, 4, 4, 4, 4, 3, 2]);
    expect(animistPreparedSlots(1)).toEqual([1]);
    expect(animistApparitionSlots(1)).toEqual([1]);
    expect(animistPreparedSlots(10)).toEqual([2, 2, 2, 2, 2]);
    expect(animistApparitionSlots(10)).toEqual([2, 2, 2, 1, 1]);
    expect(animistPreparedSlots(15)).toEqual([2, 2, 2, 2, 2, 2, 2, 1]);
    expect(animistApparitionSlots(15)).toEqual([2, 2, 2, 2, 2, 2, 1, 1]);
    expect(animistPreparedSlots(19)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(animistApparitionSlots(19)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 1]);
    expect(animistApparitionLimit(1)).toBe(2);
    expect(animistApparitionLimit(7)).toBe(3);
    expect(animistApparitionLimit(15)).toBe(4);
    expect(spellSlotsFor(10, "full", "Animist")).toEqual([2, 2, 2, 2, 2]);
    expect(spellSlotsFor(1, "full", "Cleric")).toEqual([6]);
    expect(spellSlotsFor(5, "full", "Cleric")).toEqual([3, 3, 7]);
    expect(spellSlotsFor(15, "full", "Cleric")).toEqual([3, 3, 3, 3, 3, 3, 3, 8]);
    expect(spellSlotsFor(1, "full", "Wizard")).toEqual([3]);
    expect(spellSlotsFor(1, "full", "Wizard", false)).toEqual([2]);
    expect(spellSlotsFor(5, "full", "Wizard")).toEqual([4, 4, 3]);
    expect(spellSlotsFor(1, "full", "Bard")).toEqual([2]);
    expect(spellSlotsFor(5, "full", "Bard")).toEqual([3, 3, 2]);
    expect(spellSlotsFor(1, "full", "Sorcerer")).toEqual([3]);
    expect(spellSlotsFor(1, "full", "Oracle")).toEqual([3]);
    expect(spellSlotsFor(3, "full", "Sorcerer")).toEqual([4, 3]);
    expect(spellSlotsFor(5, "full", "Oracle")).toEqual([4, 4, 3]);
    expect(fullCasterSlots(19)).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 1]);
    expect(fullCasterSlots(20)).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 1]);
    expect(boundedCasterSlots(19)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(boundedCasterSlots(20)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(spellSlotsFor(19, "full", "Wizard")).toEqual([4, 4, 4, 4, 4, 4, 4, 4, 4, 1]);
    expect(spellSlotsFor(19, "full", "Cleric")).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 7]);
    expect(spellSlotsFor(19, "bounded", "Psychic")).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 1]);
    expect(spellSlotsFor(19, "bounded", "Necromancer")).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 1]);
    expect(spellSlotsFor(19, "bounded", "Magus")).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(ordinarySpellSlotsFor(1, "full", "Cleric")).toEqual([2]);
    expect(ordinarySpellSlotsFor(5, "full", "Cleric")).toEqual([3, 3, 2]);
    expect(ordinarySpellSlotsFor(19, "full", "Cleric")).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3, 1]);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Wizard"))).toBe(10);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Cleric"))).toBe(5);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Oracle"))).toBe(5);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Sorcerer"))).toBe(4);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Psychic"))).toBe(3);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Animist"))).toBe(2);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Magus"))).toBe(8);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Witch"))).toBe(10);
    expect(cantripLimitFor(classes.find((entry) => entry.name === "Necromancer"))).toBe(8);
    expect(cantripPreparedLimitFor(classes.find((entry) => entry.name === "Wizard"))).toBe(5);
    expect(cantripPreparedLimitFor(classes.find((entry) => entry.name === "Magus"))).toBe(5);
    expect(cantripPreparedLimitFor(classes.find((entry) => entry.name === "Witch"))).toBe(5);
    expect(cantripPreparedLimitFor(classes.find((entry) => entry.name === "Necromancer"))).toBe(5);
    expect(cantripPreparedLimitFor(classes.find((entry) => entry.name === "Animist"))).toBe(2);
    expect(cantripPreparedLimitFor(classes.find((entry) => entry.name === "Sorcerer"))).toBeNull();
    const heal = spells.find((entry) => entry.name === "Heal")!;
    const fireball = spells.find((entry) => entry.name === "Fireball")!;
    const abadar = deities.find((entry) => entry.name === "Abadar")!;
    expect(isFontSpell(heal, abadar)).toBe(true);
    expect(isFontSpell(fireball, abadar)).toBe(false);
  });

  it("tracks cleric divine font separately from ordinary slots", () => {
    expect(divineFontInfo(1, "Cleric")).toEqual({ slots: 4, rank: 1 });
    expect(divineFontInfo(5, "Cleric")).toEqual({ slots: 5, rank: 3 });
    expect(divineFontInfo(15, "Cleric")).toEqual({ slots: 6, rank: 8 });
    expect(divineFontInfo(19, "Cleric")).toEqual({ slots: 6, rank: 10 });
    expect(divineFontInfo(10, "Wizard")).toBeNull();
  });

  it("splits prepared font copies from ordinary slots and validates the split", () => {
    const { draft, context } = buildCleric();
    const abadar = context.deity!;
    const bless = spells.find((entry) => entry.name === "Bless")!;
    const heal = spells.find((entry) => entry.name === "Heal")!;
    const harm = spells.find((entry) => entry.name === "Harm")!;
    const spellMap = { [bless.id]: bless, [heal.id]: heal, [harm.id]: harm };
    context.spells[heal.id] = heal;
    context.spells[harm.id] = harm;

    const splitAt = (
      prepared: string[],
      fontRank: number | null = 1,
      fontSlots = 4,
      rank = 1,
      deity = abadar
    ) =>
      preparedSlotSplits(prepared, spellMap, deity, fontRank, fontSlots).get(rank) ?? {
        total: 0,
        font: 0,
      };

    expect(splitAt([bless.id, bless.id, bless.id])).toEqual({ total: 3, font: 0 });
    expect(splitAt([bless.id, bless.id, heal.id, heal.id, heal.id, heal.id])).toEqual({
      total: 6,
      font: 4,
    });
    // A fifth Heal spills into an ordinary slot.
    expect(splitAt([bless.id, heal.id, heal.id, heal.id, heal.id, heal.id])).toEqual({
      total: 6,
      font: 4,
    });
    expect(splitAt([bless.id, bless.id, ...Array(5).fill(heal.id)])).toEqual({
      total: 7,
      font: 4,
    });
    expect(splitAt([harm.id, harm.id, harm.id, heal.id, heal.id, heal.id])).toEqual({
      total: 6,
      font: 4,
    });
    // A heal-only deity does not let Harm fill font slots.
    expect(
      splitAt([harm.id, harm.id, harm.id, heal.id, heal.id, heal.id], 1, 4, 1, {
        ...abadar,
        font: ["heal"],
      })
    ).toEqual({ total: 6, font: 3 });
    // Font rank moves with level; rank-1 Heals no longer fill font slots.
    expect(splitAt([bless.id, bless.id, bless.id, heal.id, heal.id, heal.id], 3, 5, 1)).toEqual({
      total: 6,
      font: 0,
    });

    const spellErrors = (prepared: string[]) => {
      draft.spells.prepared = prepared;
      return computeCharacter(draft, context).validation.filter(
        (issue) => issue.step === "spells" && issue.severity === "error"
      );
    };

    expect(spellErrors([bless.id, bless.id])).toEqual([]);
    expect(
      spellErrors([bless.id, bless.id, bless.id]).some((issue) =>
        issue.message.includes("3 rank 1 spells prepared in ordinary slots")
      )
    ).toBe(true);
    expect(spellErrors([bless.id, bless.id, heal.id, heal.id, heal.id, heal.id])).toEqual([]);
    expect(
      spellErrors([bless.id, bless.id, bless.id, heal.id, heal.id, heal.id]).some((issue) =>
        issue.message.includes("3 rank 1 spells prepared in ordinary slots")
      )
    ).toBe(true);
    expect(
      spellErrors([bless.id, bless.id, bless.id, heal.id, heal.id, heal.id, heal.id]).some(
        (issue) => issue.message.includes("7 rank 1 spells prepared but only 6 slots")
      )
    ).toBe(true);
  });

  it("treats a deity's favored weapon as proficient", () => {
    const { draft, context } = buildCleric();
    const iomedae = deities.find((entry) => entry.name === "Iomedae")!;
    const longsword = equipment.find((entry) => entry.name === "Longsword")!;
    draft.deityId = iomedae.id;
    draft.equipment = [{ itemId: longsword.id, quantity: 1, equipped: true }];
    const withSword: CharacterContext = {
      ...context,
      deity: iomedae,
      equipment: { [longsword.id]: longsword },
    };
    const derived = computeCharacter(draft, withSword);
    // Clerics are untrained in martial weapons, but Iomedae grants the
    // longsword as a favored weapon. 3 (trained) + 2 (Strength) = 5.
    expect(derived.attacks.find((attack) => attack.name === "Longsword")?.attackBonus).toBe(5);
  });

  it("does not add weapon potency to damage", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const ankylostar = equipment.find((entry) => entry.name === "Ankylostar")!;
    expect(ankylostar.weapon?.bonus).toBe(2);
    const draft = emptyCharacterDraft("Magic Weapon");
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [{ itemId: ankylostar.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, {
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [ankylostar.id]: ankylostar },
    });
    const attack = derived.attacks.find((entry) => entry.sourceItemId === ankylostar.id);
    // Potency improves the attack roll, while the +2 greater striking rune is
    // already reflected in the 3d6 base damage. Strength is +2 here.
    expect(attack?.damageFormula).toBe("3d6+2");
    expect(attack?.notes).toContain("+2 attack potency");
  });

  it("gives thrown weapons a Dexterity attack and Strength damage profile", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const dagger = equipment.find((entry) => entry.name === "Dagger")!;
    const spear = equipment.find((entry) => entry.name === "Spear")!;
    const draft = emptyCharacterDraft("Thrown Weapons");
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [
      { itemId: dagger.id, quantity: 1, equipped: true },
      { itemId: spear.id, quantity: 1, equipped: true },
    ];
    const derived = computeCharacter(draft, {
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [dagger.id]: dagger, [spear.id]: spear },
    });
    const daggerAttack = derived.attacks.find((entry) => entry.sourceItemId === dagger.id);
    const spearAttack = derived.attacks.find((entry) => entry.sourceItemId === spear.id);
    expect(daggerAttack).toMatchObject({ ranged: true, range: 10, damageFormula: "1d4+2" });
    expect(spearAttack).toMatchObject({ ranged: true, range: 20, damageFormula: "1d6+2" });
    expect(daggerAttack?.notes).toContain("Thrown 10 ft");
    expect(spearAttack?.notes).toContain("Thrown 20 ft");
    expect(daggerAttack?.attackBonus).toBe(proficiencyBonus(2, 1) + derived.abilityMods.dex);
    const meleeDagger = derived.attacks.find(
      (entry) => entry.sourceItemId === dagger.id && !entry.ranged
    );
    expect(meleeDagger?.name).toBe("Dagger (melee)");
    expect(meleeDagger?.attackBonus).toBe(proficiencyBonus(2, 1) + derived.abilityMods.str);

    const javelin = equipment.find((entry) => entry.name === "Javelin")!;
    const javelinDraft = emptyCharacterDraft("Javelin Fighter");
    javelinDraft.classId = fighter.id;
    javelinDraft.keyAbility = "str";
    javelinDraft.equipment = [{ itemId: javelin.id, quantity: 1, equipped: true }];
    const javelinDerived = computeCharacter(javelinDraft, {
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [javelin.id]: javelin },
    });
    const thrownJavelin = javelinDerived.attacks.find(
      (entry) => entry.sourceItemId === javelin.id && entry.ranged
    );
    expect(thrownJavelin?.range).toBe(javelin.weapon?.range ?? 30);
  });

  it("exposes the two-handed damage profile for a one-handed weapon", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const bastardSword = equipment.find((entry) => entry.name === "Bastard Sword")!;
    const draft = emptyCharacterDraft("Two-Hand Weapon");
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [{ itemId: bastardSword.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, {
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [bastardSword.id]: bastardSword },
    });
    const attack = derived.attacks.find((entry) => entry.sourceItemId === bastardSword.id);
    expect(attack?.twoHandDamageFormula).toBe("1d12+2");
    expect(attack?.notes).toContain("Two-handed 1d12+2");
  });

  it("reports two-hand, deadly, fatal, forceful, and backstabber trait effects", () => {
    expect(twoHandDamageDie(["two-hand-d10"])).toBe("d10");
    expect(twoHandDamageDie(["versatile-p"])).toBeNull();
    expect(weaponCriticalTraitDamage(["deadly-d10"], 3)).toEqual([
      expect.objectContaining({ trait: "deadly", formula: "2d10", extraDice: 2 }),
    ]);
    expect(weaponCriticalTraitDamage(["fatal-d12"], 1)).toEqual([
      expect.objectContaining({ trait: "fatal", formula: "1d12", extraDice: 1 }),
    ]);
    const notes = weaponTraitDamageNotes(["deadly-d8", "forceful", "backstabber"], 2);
    expect(notes).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Deadly d8"),
        expect.stringContaining("Forceful"),
        expect.stringContaining("Backstabber"),
      ])
    );
  });

  it("matches a hyphenated deity weapon slug to the item name", () => {
    const { draft, context } = buildCleric();
    const achaekek = deities.find((entry) => entry.name === "Achaekek")!;
    const sawtoothSaber = equipment.find((entry) => entry.name === "Sawtooth Saber")!;
    draft.deityId = achaekek.id;
    draft.deitySkill = null;
    draft.equipment = [{ itemId: sawtoothSaber.id, quantity: 1, equipped: true }];
    const withSaber: CharacterContext = {
      ...context,
      deity: achaekek,
      equipment: { [sawtoothSaber.id]: sawtoothSaber },
    };
    const derived = computeCharacter(draft, withSaber);
    // Achaekek's favored weapon is stored as "sawtooth-saber" upstream; it
    // must still match the "Sawtooth Saber" item and grant trained proficiency.
    expect(derived.attacks.find((attack) => attack.name === "Sawtooth Saber")?.attackBonus).toBe(5);
  });

  it("applies a Fighter's fixed class skill choice", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const { draft, context } = buildCleric();
    draft.classId = fighter.id;
    draft.classChoices = {};
    draft.deityId = null;
    draft.deitySkill = null;
    draft.skills.classSkills = [];
    const fighterContext: CharacterContext = {
      ...context,
      classData: fighter,
      deity: null,
    };
    const missing = computeCharacter(draft, fighterContext);
    expect(
      missing.validation.some((issue) => issue.message.includes("Acrobatics or Athletics"))
    ).toBe(true);
    draft.skills.classSkills = ["athletics"];
    const chosen = computeCharacter(draft, fighterContext);
    expect([...grantedTrainedSkills(draft, fighterContext)]).toContain("athletics");
    expect(
      chosen.validation.filter(
        (issue) => issue.step === "skills" && issue.message.includes("Acrobatics or Athletics")
      )
    ).toEqual([]);
  });

  it("uses the chosen Awakened Animal size and heritage speed", () => {
    const awakened = ancestries.find((entry) => entry.name === "Awakened Animal")!;
    const running = heritages.find((entry) => entry.name === "Running Animal")!;
    const { draft, context } = buildCleric();
    draft.ancestryId = awakened.id;
    draft.heritageId = running.id;
    draft.ancestrySize = "lg";
    const awakenedContext: CharacterContext = {
      ...context,
      ancestry: awakened,
      heritage: running,
    };
    const large = computeCharacter(draft, awakenedContext);
    expect(large.size).toBe("lg");
    expect(large.speed).toBe(30);
    draft.ancestrySize = "tiny";
    const tiny = computeCharacter(draft, awakenedContext);
    expect(large.maxHp - tiny.maxHp).toBe(4);
    draft.ancestrySize = null;
    const missing = computeCharacter(draft, awakenedContext);
    expect(missing.validation.some((issue) => issue.message.includes("choose your size"))).toBe(
      true
    );
  });

  it("applies the Encumbered condition when carried Bulk exceeds capacity", () => {
    const { draft, context } = buildCleric();
    const chainMail = equipment.find((entry) => entry.name === "Chain Mail")!;
    draft.equipment = [{ itemId: chainMail.id, quantity: 10, equipped: false }];
    const encumbered = computeCharacter(draft, {
      ...context,
      equipment: { [chainMail.id]: chainMail },
    });
    // Ten carried chain mails are 20 Bulk plus 10 carried-armor Bulk.
    expect(encumbered.bulk.total).toBe(30);
    expect(encumbered.bulk.encumbered).toBe(true);
    expect(encumbered.conditionEffects.notes.some((note) => note.startsWith("Encumbered:"))).toBe(
      true
    );
    expect(encumbered.conditionEffects.speed).toBe(-10);
    expect(
      encumbered.validation.some((issue) => issue.message.includes("above your maximum"))
    ).toBe(true);
  });

  it("counts every thousand carried coins as one Bulk", () => {
    const { draft, context } = buildCleric();
    draft.equipment = [];
    draft.currency = { gp: 2_500, sp: 0, cp: 0 };
    const derived = computeCharacter(draft, context);
    expect(derived.bulk.total).toBe(2);
  });

  it("applies warpriest doctrine armor proficiency", () => {
    const { draft, context } = buildCleric();
    const chainMail = equipment.find((entry) => entry.name === "Chain Mail")!;
    draft.equipment = [{ itemId: chainMail.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, {
      ...context,
      equipment: { [chainMail.id]: chainMail },
    });
    // 10 + Dex 1 (capped at 1) + armor 4 + trained proficiency 3.
    expect(derived.prof.defenses.medium).toBe(1);
    expect(derived.ac).toBe(18);
  });

  it("adds class-granted custom lore such as Esoteric Lore", () => {
    const thaumaturge = classes.find((entry) => entry.name === "Thaumaturge")!;
    const draft = emptyCharacterDraft("Test Thaumaturge");
    draft.classId = thaumaturge.id;
    const derived = computeCharacter(draft, {
      classData: thaumaturge,
      feats: {},
      spells: {},
      equipment: {},
    });
    const esoteric = derived.lore.find((entry) => entry.name === "Esoteric Lore");
    // Charisma 12 (class key boost) gives a +1 modifier on top of training.
    expect(esoteric).toMatchObject({ rank: 1, mod: 4 });
  });

  it("enforces the skill rank cap at each increase level", () => {
    const { draft, context } = buildCleric();
    draft.level = 9;
    draft.skills.increases = {
      "3": "athletics",
      "5": "athletics",
      "7": "athletics",
      "9": "athletics",
    };
    const derived = computeCharacter(draft, context);
    expect(derived.skills.find((skill) => skill.id === "athletics")?.rank).toBe(4);
    expect(
      derived.validation.some((issue) =>
        issue.message.includes("above the proficiency rank allowed")
      )
    ).toBe(true);
  });

  it("adds half Strength to propulsive ranged damage", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const bow = equipment.find((entry) => entry.name === "Composite Longbow")!;
    const draft = emptyCharacterDraft("Test Archer");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["str", "dex"];
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [{ itemId: bow.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [bow.id]: bow },
    });
    expect(derived.abilities.str).toBe(16);
    // Propulsive adds half the Strength modifier (+3 / 2 = +1).
    expect(
      derived.attacks.find((attack) => attack.name === "Composite Longbow")?.damageFormula
    ).toBe("1d8+1");
  });

  it("gives gunslingers expert proficiency with firearms at 1st level", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const gunslinger = classes.find((entry) => entry.name === "Gunslinger")!;
    const pistol = equipment.find((entry) => entry.name === "Dueling Pistol")!;
    const draft = emptyCharacterDraft("Test Gunslinger");
    draft.ancestryId = human.id;
    draft.classId = gunslinger.id;
    draft.keyAbility = "dex";
    draft.boosts.ancestry = ["dex", "con"];
    draft.boosts.free = ["dex", "con", "wis", "cha"];
    draft.equipment = [{ itemId: pistol.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: gunslinger,
      feats: {},
      spells: {},
      equipment: { [pistol.id]: pistol },
    });
    // Expert (rank 2) from the gunslinger's firearm proficiency, not just the
    // trained martial-weapon rank: 5 + Dexterity 3 = 8.
    expect(derived.attacks.find((attack) => attack.name === "Dueling Pistol")?.attackBonus).toBe(8);
  });

  it("keeps non-land ancestry speeds", () => {
    const merfolk = ancestries.find((entry) => entry.name === "Merfolk")!;
    const draft = emptyCharacterDraft("Merfolk");
    draft.ancestryId = merfolk.id;
    const derived = computeCharacter(draft, {
      ancestry: merfolk,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(derived.speed).toBe(5);
    expect(derived.otherSpeeds).toContainEqual({ type: "swim", value: 25 });
  });

  it("applies automatic class-feature skill rank upgrades", () => {
    const inventor = classes.find((entry) => entry.name === "Inventor")!;
    const draft = emptyCharacterDraft("Test Inventor");
    draft.classId = inventor.id;
    draft.level = 7;
    const derived = computeCharacter(draft, {
      classData: inventor,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(derived.skills.find((skill) => skill.id === "crafting")?.rank).toBe(3);
  });

  it("reports conditional class damage without inflating base attacks", () => {
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const barbarian = classes.find((entry) => entry.name === "Barbarian")!;
    const swashbuckler = classes.find((entry) => entry.name === "Swashbuckler")!;
    expect(classSituationalDamage(rogue, 17, false, { weaponTraits: ["finesse"] })).toContainEqual({
      formula: "4d6",
      type: "precision",
      label: "Sneak Attack",
    });
    expect(classSituationalDamage(barbarian, 11, false)).toContainEqual({
      formula: "2",
      type: "untyped",
      label: "Rage",
    });
    expect(
      classSituationalDamage(barbarian, 11, false, { weaponTraits: ["agile"] })
    ).toContainEqual({
      formula: "1",
      type: "untyped",
      label: "Rage",
    });
    // Finesse alone does not halve Rage; only agile attacks do.
    expect(
      classSituationalDamage(barbarian, 11, false, { weaponTraits: ["finesse"] })
    ).toContainEqual({
      formula: "2",
      type: "untyped",
      label: "Rage",
    });
    expect(classSituationalDamage(barbarian, 11, true)).toEqual([]);
    expect(
      classSituationalDamage(swashbuckler, 5, false, { weaponTraits: ["finesse"] })
    ).toContainEqual({
      formula: "3",
      type: "precision",
      label: "Precise Strike (+1)",
    });
    expect(monkUnarmedDamage(1)).toBe("1d6");
    expect(monkUnarmedDamage(10)).toBe("1d6");
    expect(monkUnarmedDamage(20)).toBe("1d6");
  });

  it("scales Rage damage for Fury and Animal instincts", () => {
    const barbarian = classes.find((entry) => entry.name === "Barbarian")!;
    const rage = (level: number, choices: string[], unarmed = false, traits: string[] = []) =>
      classSituationalDamage(barbarian, level, false, {
        choices,
        unarmed,
        weaponTraits: traits,
      }).find((entry) => entry.label === "Rage")?.formula;
    expect(rage(1, ["Fury Instinct"])).toBe("3");
    expect(rage(7, ["Fury Instinct"])).toBe("7");
    expect(rage(15, ["Fury Instinct"])).toBe("13");
    expect(rage(7, ["Fury Instinct"], false, ["agile"])).toBe("3");
    expect(rage(15, ["Fury Instinct"], false, ["agile"])).toBe("6");
    expect(rage(7, ["Animal Instinct"], true)).toBe("5");
    expect(rage(15, ["Animal Instinct"], true)).toBe("12");
    expect(rage(7, ["Animal Instinct"], false)).toBe("2");
  });

  it("enforces spontaneous spell repertoire limits", () => {
    const bard = classes.find((entry) => entry.name === "Bard")!;
    const summoner = classes.find((entry) => entry.name === "Summoner")!;
    expect(spellRepertoireLimits(bard, 1)).toEqual({
      cantrips: 5,
      ranks: [2],
      subtractGranted: false,
    });
    expect(spellRepertoireLimits(bard, 5)).toEqual({
      cantrips: 5,
      ranks: [3, 3, 2],
      subtractGranted: false,
    });
    expect(spellRepertoireLimits(summoner, 3)).toEqual({
      cantrips: 5,
      ranks: [2, 1],
      subtractGranted: false,
    });
    expect(spellRepertoireLimits(bard, 20)?.ranks[9]).toBe(2);
    expect(
      spellRepertoireLimits(
        classes.find((entry) => entry.name === "Wizard")!,
        5
      )
    ).toBeNull();

    const rankOne = spells.filter((spell) => spell.rank === 1).slice(0, 4);
    const draft = emptyCharacterDraft("Test Bard");
    draft.classId = bard.id;
    draft.spells.known = rankOne.map((spell) => spell.id);
    const context: CharacterContext = {
      classData: bard,
      feats: {},
      spells: Object.fromEntries(rankOne.map((spell) => [spell.id, spell])),
      equipment: {},
    };
    const over = computeCharacter(draft, context);
    expect(
      over.validation.some((issue) =>
        issue.message.includes("knows 4 rank 1 spells but the repertoire allows 2")
      )
    ).toBe(true);

    draft.spells.known = rankOne.slice(0, 2).map((spell) => spell.id);
    const legal = computeCharacter(draft, context);
    expect(
      legal.validation.some((issue) =>
        issue.message.includes("rank 1 spells but the repertoire allows")
      )
    ).toBe(false);
  });

  it("checks prepared spell slot limits", () => {
    const wizard = classes.find((entry) => entry.name === "Wizard")!;
    const rankOne = spells.filter((spell) => spell.rank === 1).slice(0, 4);
    const draft = emptyCharacterDraft("Test Wizard");
    draft.classId = wizard.id;
    draft.spells.known = rankOne.map((spell) => spell.id);
    draft.spells.prepared = rankOne.map((spell) => spell.id);
    const context: CharacterContext = {
      classData: wizard,
      feats: {},
      spells: Object.fromEntries(rankOne.map((spell) => [spell.id, spell])),
      equipment: {},
    };
    const over = computeCharacter(draft, context);
    expect(
      over.validation.some((issue) =>
        issue.message.includes("4 rank 1 spells prepared but only 3 slots")
      )
    ).toBe(true);

    draft.spells.prepared = rankOne.slice(0, 3).map((spell) => spell.id);
    const legal = computeCharacter(draft, context);
    expect(
      legal.validation.some((issue) => issue.message.includes("spells prepared but only"))
    ).toBe(false);
  });

  it("grants the chosen background starting feat", () => {
    const antiThrune = backgrounds.find((entry) => entry.name === "Anti-Thrune Saboteur")!;
    const dirtyTrick = feats.find((entry) => entry.name === "Dirty Trick")!;
    const draft = emptyCharacterDraft("Saboteur");
    draft.backgroundId = antiThrune.id;
    const context: CharacterContext = {
      background: antiThrune,
      feats: {},
      spells: {},
      equipment: {},
    };
    const missing = computeCharacter(draft, context);
    expect(
      missing.validation.some((issue) => issue.message.includes("Choose your starting feat"))
    ).toBe(true);

    draft.backgroundFeat = dirtyTrick.id;
    const selected = computeCharacter(draft, context);
    expect(selected.grantedFeats.map((feat) => feat.name)).toContain("Dirty Trick");
    expect(
      selected.validation.some((issue) => issue.message.includes("Choose your starting feat"))
    ).toBe(false);
  });

  it("adds background-granted Lore choices", () => {
    const timeTraveler = backgrounds.find((entry) => entry.name === "Time Traveler")!;
    const draft = emptyCharacterDraft("Time Traveler");
    draft.backgroundId = timeTraveler.id;
    draft.skills.backgroundLore = ["Farming Lore", "Sailing Lore", "Warfare Lore"];
    const context: CharacterContext = {
      background: timeTraveler,
      feats: {},
      spells: {},
      equipment: {},
    };
    const derived = computeCharacter(draft, context);
    expect(derived.lore.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(["Farming Lore", "Sailing Lore", "Warfare Lore"])
    );
    expect(
      derived.validation.some((issue) =>
        issue.message.includes("Choose 3 Lore skills for Time Traveler")
      )
    ).toBe(false);

    const missing = computeCharacter(
      { ...draft, skills: { ...draft.skills, backgroundLore: [] } },
      context
    );
    expect(
      missing.validation.some((issue) =>
        issue.message.includes("Choose 3 Lore skills for Time Traveler")
      )
    ).toBe(true);
  });

  it("evaluates common feat prerequisites", () => {
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const ranger = classes.find((entry) => entry.name === "Ranger")!;
    const titan = feats.find((entry) => entry.name === "Titan Wrestler")!;
    const harder = feats.find((entry) => entry.name === "The Harder They Fall (Kingmaker)")!;
    const draft = emptyCharacterDraft("Prereq Rogue");
    draft.classId = rogue.id;
    draft.feats.skill["1"] = titan.id;
    const context: CharacterContext = {
      classData: rogue,
      feats: { [titan.id]: titan },
      spells: {},
      equipment: {},
      featNames: feats.map((feat) => feat.name.toLowerCase()),
    };
    const untrained = computeCharacter(draft, context);
    expect(featPrerequisiteStatus(titan, draft, context, untrained).status).toBe("unmet");
    expect(featAvailability(titan, draft, context, untrained)).toBe("blocked");
    expect(
      untrained.validation.some((issue) =>
        issue.message.includes("Titan Wrestler prerequisites are not met")
      )
    ).toBe(true);
    expect(checkFeatPrerequisite("Strength +2", draft, context, untrained)).toBe("unmet");

    draft.skills.trained = ["athletics"];
    const trained = computeCharacter(draft, context);
    expect(featPrerequisiteStatus(titan, draft, context, trained).status).toBe("met");
    expect(featAvailability(titan, draft, context, trained)).toBe("available");
    expect(
      featPrerequisiteStatus(harder, draft, { ...context, classData: ranger }, trained).status
    ).toBe("met");
    expect(
      checkFeatPrerequisite("trained in Athletics or Acrobatics", draft, context, trained)
    ).toBe("met");
    expect(
      trained.validation.some((issue) =>
        issue.message.includes("Titan Wrestler prerequisites are not met")
      )
    ).toBe(false);
  });

  it("does not treat unarmed training as martial weapon proficiency", () => {
    const monk = classes.find((entry) => entry.name === "Monk")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const monkDraft = emptyCharacterDraft("Martial Prereq Monk");
    monkDraft.classId = monk.id;
    monkDraft.keyAbility = "str";
    const monkContext: CharacterContext = {
      classData: monk,
      feats: {},
      spells: {},
      equipment: {},
    };
    const monkDerived = computeCharacter(monkDraft, monkContext);
    expect(
      checkFeatPrerequisite("trained in all martial weapons", monkDraft, monkContext, monkDerived)
    ).toBe("unmet");
    expect(
      checkFeatPrerequisite(
        "trained in martial weapons and unarmed attacks",
        monkDraft,
        monkContext,
        monkDerived
      )
    ).toBe("met");

    const fighterDraft = emptyCharacterDraft("Martial Prereq Fighter");
    fighterDraft.classId = fighter.id;
    fighterDraft.keyAbility = "str";
    const fighterContext: CharacterContext = {
      classData: fighter,
      feats: {},
      spells: {},
      equipment: {},
    };
    expect(
      checkFeatPrerequisite(
        "trained in all martial weapons",
        fighterDraft,
        fighterContext,
        computeCharacter(fighterDraft, fighterContext)
      )
    ).toBe("met");
  });

  it("marks story and campaign prerequisites as needing review", () => {
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const draft = emptyCharacterDraft("Story Rogue");
    draft.classId = rogue.id;
    const derived = computeCharacter(draft, {
      classData: rogue,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(
      checkFeatPrerequisite(
        "member of the Pathfinder Society",
        draft,
        {
          classData: rogue,
          feats: {},
          spells: {},
          equipment: {},
        },
        derived
      )
    ).toBe("unknown");
  });

  it("enforces the archetype dedication lockout", () => {
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const acrobat = feats.find((entry) => entry.name === "Acrobat Dedication")!;
    const contortionist = feats.find((entry) => entry.name === "Contortionist")!;
    const dodgeAway = feats.find((entry) => entry.name === "Dodge Away")!;
    const fighterDedication = feats.find((entry) => entry.name === "Fighter Dedication")!;
    const base = emptyCharacterDraft("Archetype Rogue");
    base.classId = rogue.id;
    base.keyAbility = "dex";
    base.level = 8;
    base.boosts.free = ["str", "dex", "con", "wis"];
    base.boosts.levels["5"] = ["str", "dex", "con", "wis"];
    base.skills.trained = ["acrobatics"];
    base.feats.class["2"] = acrobat.id;
    base.feats.class["4"] = contortionist.id;
    base.feats.class["6"] = dodgeAway.id;
    base.feats.class["8"] = fighterDedication.id;

    const allowed = computeCharacter(base, contextForDraft(base));
    expect(
      allowed.validation.some((issue) => issue.message.includes("requires two other Acrobat"))
    ).toBe(false);

    const locked = structuredClone(base);
    delete locked.feats.class["6"];
    const rejected = computeCharacter(locked, contextForDraft(locked));
    expect(
      rejected.validation.some((issue) =>
        issue.message.includes("requires two other Acrobat archetype feats")
      )
    ).toBe(true);
  });

  it("allows a recorded GM prerequisite override and keeps it visible in the ledger", () => {
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const titan = feats.find((entry) => entry.name === "Titan Wrestler")!;
    const draft = emptyCharacterDraft("Override Rogue");
    draft.classId = rogue.id;
    draft.feats.skill["1"] = titan.id;
    const context: CharacterContext = {
      classData: rogue,
      feats: { [titan.id]: titan },
      featNames: feats.map((feat) => feat.name.toLowerCase()),
      spells: {},
      equipment: {},
    };
    const blocked = computeCharacter(draft, context);
    expect(
      blocked.validation.some(
        (issue) =>
          issue.severity === "error" &&
          issue.message.includes("Titan Wrestler prerequisites are not met")
      )
    ).toBe(true);
    expect(blocked.prerequisiteOverrides).toEqual([]);

    const overridden = {
      ...draft,
      featPrerequisiteOverrides: { [titan.id]: "GM granted for backstory" },
    };
    const derived = computeCharacter(overridden, context);
    expect(featPrerequisiteStatus(titan, overridden, context, derived).status).toBe("met");
    expect(
      derived.validation.some(
        (issue) => issue.severity === "error" && issue.message.includes("Titan Wrestler")
      )
    ).toBe(false);
    expect(
      derived.validation.some(
        (issue) =>
          issue.severity === "warning" &&
          issue.message.includes(
            "GM override applied to Titan Wrestler prerequisites: GM granted for backstory"
          )
      )
    ).toBe(true);
    expect(derived.prerequisiteOverrides).toEqual([
      {
        featId: titan.id,
        featName: titan.name,
        note: "GM granted for backstory",
        active: true,
        waived: ["trained in Athletics"],
      },
    ]);
  });

  it("does not let a prerequisite override bypass class access", () => {
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const doubleSlice = feats.find((entry) => entry.name === "Double Slice")!;
    const draft = emptyCharacterDraft("Access Override Rogue");
    draft.classId = rogue.id;
    draft.level = 2;
    draft.feats.class["2"] = doubleSlice.id;
    draft.featPrerequisiteOverrides = { [doubleSlice.id]: "GM note" };
    const context: CharacterContext = {
      classData: rogue,
      feats: { [doubleSlice.id]: doubleSlice },
      featNames: feats.map((feat) => feat.name.toLowerCase()),
      spells: {},
      equipment: {},
    };
    const derived = computeCharacter(draft, context);
    expect(featPrerequisiteStatus(doubleSlice, draft, context, derived).status).toBe("unmet");
    expect(
      derived.validation.some(
        (issue) =>
          issue.severity === "error" &&
          issue.message.includes(`${doubleSlice.name} is not available to Rogue`)
      )
    ).toBe(true);
  });

  it("normalizes stored feat prerequisite overrides", () => {
    const draft = normalizeCharacterDraft({
      name: "Override Normalization",
      featPrerequisiteOverrides: {
        "feat:approved": "  approved note  ",
        "feat:blank": "   ",
        "bad-key": "ignored",
        "feat:number": 7,
      },
    });
    expect(draft.featPrerequisiteOverrides).toEqual({
      "feat:approved": "approved note",
      "feat:blank": "",
    });
    expect(emptyCharacterDraft("Defaults").featPrerequisiteOverrides).toEqual({});
  });

  it("validates prerequisites on a feat granted by another feat", () => {
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const naturalAmbition = feats.find((entry) => entry.name === "Natural Ambition")!;
    const punishingShove = feats.find((entry) => entry.name === "Punishing Shove")!;
    const draft = emptyCharacterDraft("Granted Feat Prerequisite");
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.feats.ancestry["1"] = naturalAmbition.id;
    draft.featChoices[naturalAmbition.id] = [punishingShove.id];
    const derived = computeCharacter(draft, contextForDraft(draft));
    expect(
      derived.validation.some((issue) =>
        issue.message.includes(`${punishingShove.name} prerequisites are not met`)
      )
    ).toBe(true);
    expect(derived.validation.some((issue) => issue.message.includes("trained in Athletics"))).toBe(
      true
    );
  });

  it("applies fundamental and property runes to attacks, AC, and saves", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const longsword = equipment.find((entry) => entry.name === "Longsword")!;
    const chainMail = equipment.find((entry) => entry.name === "Chain Mail")!;
    const weaponPotency = equipment.find((entry) => entry.name === "Weapon Potency (+1)")!;
    const striking = equipment.find((entry) => entry.name === "Striking")!;
    const armorPotency = equipment.find((entry) => entry.name === "Armor Potency (+1)")!;
    const resilient = equipment.find((entry) => entry.name === "Resilient")!;
    const flaming = equipment.find((entry) => entry.name === "Flaming")!;

    const draft = emptyCharacterDraft("Rune Fighter");
    draft.level = 5;
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["str", "dex"];
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [
      { itemId: longsword.id, quantity: 1, equipped: true },
      { itemId: chainMail.id, quantity: 1, equipped: true },
    ];
    const context: CharacterContext = {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [longsword.id]: longsword, [chainMail.id]: chainMail },
    };
    const baseline = computeCharacter(draft, context);

    draft.equipment = [
      {
        itemId: longsword.id,
        quantity: 1,
        equipped: true,
        runes: [weaponPotency.id, striking.id, flaming.id],
      },
      {
        itemId: chainMail.id,
        quantity: 1,
        equipped: true,
        runes: [armorPotency.id, resilient.id],
      },
    ];
    const runedContext: CharacterContext = {
      ...context,
      equipment: {
        ...context.equipment,
        [weaponPotency.id]: weaponPotency,
        [striking.id]: striking,
        [armorPotency.id]: armorPotency,
        [resilient.id]: resilient,
        [flaming.id]: flaming,
      },
    };
    const runed = computeCharacter(draft, runedContext);
    const baselineSword = baseline.attacks.find((attack) => attack.name === "Longsword")!;
    const runedSword = runed.attacks.find((attack) => attack.name === "Longsword")!;

    expect(runedSword.attackBonus).toBe(baselineSword.attackBonus + 1);
    expect(runedSword.damageFormula.startsWith("2d8")).toBe(true);
    expect(runedSword.extraDamage).toEqual([{ formula: "1d6", type: "fire", label: "Flaming" }]);
    expect(runed.ac).toBe(baseline.ac + 1);
    expect(runed.saves.fortitude).toBe(baseline.saves.fortitude + 1);
    expect(runed.saves.reflex).toBe(baseline.saves.reflex + 1);
    expect(runed.saves.will).toBe(baseline.saves.will + 1);
    expect(runed.wealth.spent).toBeGreaterThan(baseline.wealth.spent);
  });

  it("applies reinforcing runes to shield durability", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const shield = equipment.find((entry) => entry.name === "Broadleaf Shield")!;
    const reinforcing = equipment.find((entry) => entry.name === "Reinforcing Rune (Minor)")!;
    const draft = emptyCharacterDraft("Shield Fighter");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.equipment = [
      {
        itemId: shield.id,
        quantity: 1,
        equipped: true,
        runes: [reinforcing.id],
      },
    ];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [shield.id]: shield, [reinforcing.id]: reinforcing },
    });
    expect(derived.shield).toMatchObject({
      name: "Broadleaf Shield",
      hardness: 7,
      hp: 60,
      brokenThreshold: 30,
    });
  });

  it("never lowers a superior shield below its base durability with a reinforcing rune", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const shield = equipment.find((entry) => entry.name === "Arctic Worm Chitin Shield")!;
    const reinforcing = equipment.find((entry) => entry.name === "Reinforcing Rune (Minor)")!;
    const draft = emptyCharacterDraft("Shield Fighter");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.equipment = [
      {
        itemId: shield.id,
        quantity: 1,
        equipped: true,
        runes: [reinforcing.id],
      },
    ];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [shield.id]: shield, [reinforcing.id]: reinforcing },
    });
    expect(derived.shield?.hardness).toBe(shield.shield!.hardness);
    expect(derived.shield?.hp).toBe(shield.shield!.hp);
  });

  it("adds weapon specialization damage for proficient weapons", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const longsword = equipment.find((entry) => entry.name === "Longsword")!;
    const warhammer = equipment.find((entry) => entry.name === "Warhammer")!;
    const draft = emptyCharacterDraft("Test Fighter");
    draft.level = 7;
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["str", "dex"];
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [
      { itemId: longsword.id, quantity: 1, equipped: true },
      { itemId: warhammer.id, quantity: 1, equipped: true },
    ];
    draft.weaponGroup = "sword";
    const context: CharacterContext = {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [longsword.id]: longsword, [warhammer.id]: warhammer },
    };
    const derived = computeCharacter(draft, context);
    expect(derived.prof.attacks.martial).toBe(2); // base expert, not global master
    expect(derived.prof.attacks["weapon-group-sword"]).toBe(3);
    expect(
      derived.attacks.find((attack) => attack.name === "Longsword")?.attackBonus
    ).toBeGreaterThan(
      derived.attacks.find((attack) => attack.name === "Warhammer")?.attackBonus ?? 0
    );
    expect(derived.attacks.find((attack) => attack.name === "Longsword")?.damageFormula).toBe(
      "1d8+6"
    );

    const noEquipment = computeCharacter(
      { ...draft, weaponGroup: "bow", equipment: [] },
      { ...context, equipment: {} }
    );
    expect(
      noEquipment.validation.some(
        (issue) => issue.message === "Fighter: choose a valid weapon group."
      )
    ).toBe(false);
    const badGroup = computeCharacter({ ...draft, weaponGroup: "laser" }, context);
    expect(
      badGroup.validation.some((issue) => issue.message === "Fighter: choose a valid weapon group.")
    ).toBe(true);
  });

  it("treats a magic weapon's potency as an attack bonus, not damage", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const ankylostar = equipment.find((entry) => entry.name === "Ankylostar")!;
    const draft = emptyCharacterDraft("Ankylostar Fighter");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["str", "dex"];
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [{ itemId: ankylostar.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [ankylostar.id]: ankylostar },
    });
    const attack = derived.attacks.find((entry) => entry.name === "Ankylostar")!;
    // Proficiency 5 + Strength 3 + potency 2. Greater striking supplies 3d6
    // and the potency bonus does not add a flat +2 to damage.
    expect(attack.attackBonus).toBe(10);
    expect(attack.damageFormula).toBe("3d6+3");
    expect(attack.criticalFormula).toBe("6d6+6");
  });

  it("builds deadly and fatal critical damage formulas", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const rapier = equipment.find((entry) => entry.name === "Rapier")!;
    const pick = equipment.find((entry) => entry.name === "Pick")!;
    const draft = emptyCharacterDraft("Critical Fighter");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["str", "dex"];
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [
      { itemId: rapier.id, quantity: 1, equipped: true },
      { itemId: pick.id, quantity: 1, equipped: true },
    ];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [rapier.id]: rapier, [pick.id]: pick },
    });
    expect(derived.attacks.find((entry) => entry.name === "Rapier")?.criticalFormula).toBe(
      "2d6+1d8+6"
    );
    expect(derived.attacks.find((entry) => entry.name === "Pick")?.criticalFormula).toBe("3d10+6");
  });

  it("rolls thrown weapons with Dexterity to attack and Strength to damage", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const dagger = equipment.find((entry) => entry.name === "Dagger")!;
    const draft = emptyCharacterDraft("Dagger Fighter");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["str", "dex"];
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [{ itemId: dagger.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [dagger.id]: dagger },
    });
    const attack = derived.attacks.find((entry) => entry.name === "Dagger")!;
    expect(attack.ranged).toBe(true);
    expect(attack.attackBonus).toBe(7); // proficiency 5 + Dexterity 2
    expect(attack.damageFormula).toBe("1d4+3"); // Strength 3
  });

  it("rounds light Bulk down and reduces only the worn suit of armor", () => {
    const { draft, context } = buildCleric();
    const dagger = equipment.find((entry) => entry.name === "Dagger")!;
    const chainMail = equipment.find((entry) => entry.name === "Chain Mail")!;
    draft.equipment = [{ itemId: dagger.id, quantity: 9, equipped: false }];
    let derived = computeCharacter(draft, {
      ...context,
      equipment: { ...context.equipment, [dagger.id]: dagger },
    });
    expect(derived.bulk.total).toBe(0);
    draft.equipment = [{ itemId: dagger.id, quantity: 11, equipped: false }];
    derived = computeCharacter(draft, {
      ...context,
      equipment: { ...context.equipment, [dagger.id]: dagger },
    });
    expect(derived.bulk.total).toBe(1);
    draft.equipment = [{ itemId: chainMail.id, quantity: 2, equipped: true }];
    derived = computeCharacter(draft, {
      ...context,
      equipment: { ...context.equipment, [chainMail.id]: chainMail },
    });
    // Two chain mails are 4 Bulk; wearing one reduces the total by 1, not 2.
    expect(derived.bulk.total).toBe(3);
    draft.equipment = [{ itemId: chainMail.id, quantity: 1, equipped: false }];
    derived = computeCharacter(draft, {
      ...context,
      equipment: { ...context.equipment, [chainMail.id]: chainMail },
    });
    // Carrying a suit of armor adds 1 Bulk.
    expect(derived.bulk.total).toBe(3);
  });

  it("counts a kit's bundle Bulk until its contents are unpacked", () => {
    const { draft, context } = buildCleric();
    const pack = equipment.find((entry) => entry.name === "Adventurer's Pack")!;
    draft.equipment = [{ itemId: pack.id, quantity: 1, equipped: false }];
    let derived = computeCharacter(draft, {
      ...context,
      equipment: { ...context.equipment, [pack.id]: pack },
    });
    expect(derived.bulk.total).toBe(1);
    draft.equipment = [{ itemId: pack.id, quantity: 1, equipped: false, kitContents: [] }];
    derived = computeCharacter(draft, {
      ...context,
      equipment: { ...context.equipment, [pack.id]: pack },
    });
    expect(derived.bulk.total).toBe(0);
  });

  it("raises a low ability score to 18 with Automatic Bonus Progression apex", () => {
    const { draft, context } = buildCleric();
    draft.level = 17;
    draft.abpApex = "int";
    const derived = computeCharacter(draft, { ...context, automaticBonusProgression: true });
    expect(derived.abilities.int).toBe(18);
    expect(derived.abilityMods.int).toBe(4);
  });

  it("applies Thief Dexterity damage to finesse unarmed strikes", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const rogue = classes.find((entry) => entry.name === "Rogue")!;
    const racket = rogue.choiceGroups.find((group) => group.tag === "rogue-racket")!;
    const thief = racket.options.find((option) => option.name === "Thief")!;
    const draft = emptyCharacterDraft("Thief");
    draft.ancestryId = human.id;
    draft.classId = rogue.id;
    draft.keyAbility = "dex";
    draft.boosts.ancestry = ["dex", "con"];
    draft.boosts.background = ["dex", "str"];
    draft.boosts.free = ["dex", "str", "con", "wis"];
    draft.classChoices[racket.key] = [thief.id];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: rogue,
      feats: {},
      spells: {},
      equipment: {},
    });
    expect(derived.abilityMods.dex).toBe(3);
    expect(derived.attacks.find((entry) => entry.name === "Fist")?.damageFormula).toBe("1d4+3");
  });

  it("applies Handwraps of Mighty Blows potency to unarmed attacks", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const handwraps = equipment.find((entry) => entry.name === "Handwraps of Mighty Blows")!;
    const draft = emptyCharacterDraft("Handwraps Fighter");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.keyAbility = "str";
    draft.boosts.ancestry = ["str", "dex"];
    draft.boosts.free = ["str", "dex", "con", "wis"];
    draft.equipment = [{ itemId: handwraps.id, quantity: 1, equipped: true, invested: true }];
    const derived = computeCharacter(draft, {
      ancestry: human,
      classData: fighter,
      feats: {},
      spells: {},
      equipment: { [handwraps.id]: handwraps },
    });
    expect(derived.attacks.find((entry) => entry.name === "Fist")?.attackBonus).toBe(9);
    expect(derived.attacks.some((entry) => entry.name === "Handwraps of Mighty Blows")).toBe(false);
  });

  it("applies Weapon Expertise per class and Fighter Weapon Legend globally", () => {
    const wizard = classes.find((entry) => entry.name === "Wizard")!;
    const wizardDraft = emptyCharacterDraft("Wizard 11");
    wizardDraft.classId = wizard.id;
    wizardDraft.level = 11;
    wizardDraft.keyAbility = "int";
    const wizardDerived = computeCharacter(wizardDraft, contextForDraft(wizardDraft));
    expect(wizardDerived.prof.attacks.martial).toBe(0);
    expect(wizardDerived.prof.attacks.simple).toBe(2);

    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const fighterDraft = emptyCharacterDraft("Fighter 13");
    fighterDraft.classId = fighter.id;
    fighterDraft.level = 13;
    fighterDraft.keyAbility = "str";
    fighterDraft.weaponGroup = "axe";
    const fighterDerived = computeCharacter(fighterDraft, contextForDraft(fighterDraft));
    expect(fighterDerived.prof.attacks.simple).toBe(3);
    expect(fighterDerived.prof.attacks.martial).toBe(3);
    expect(fighterDerived.prof.attacks.unarmed).toBe(3);
    expect(fighterDerived.prof.attacks.advanced).toBe(2);
    expect(fighterDerived.prof.attacks["weapon-group-axe"]).toBe(4);
    expect(fighterDerived.prof.attacks["weapon-group-axe-advanced"]).toBe(3);
  });

  it("applies Warpriest 13 armor proficiencies and allows Kineticist single or dual gates", () => {
    const dwarf = ancestries.find((entry) => entry.name === "Dwarf")!;
    const acolyte = backgrounds.find((entry) => entry.name === "Acolyte")!;
    const cleric = classes.find((entry) => entry.name === "Cleric")!;
    const doctrine = cleric.choiceGroups.find((group) => group.tag === "cleric-doctrine")!;
    const warpriest = doctrine.options.find((option) => option.name === "Warpriest")!;
    const clericDraft = emptyCharacterDraft("Warpriest 13");
    clericDraft.ancestryId = dwarf.id;
    clericDraft.backgroundId = acolyte.id;
    clericDraft.classId = cleric.id;
    clericDraft.keyAbility = "wis";
    clericDraft.level = 13;
    clericDraft.classChoices[doctrine.key] = [warpriest.id];
    const clericDerived = computeCharacter(clericDraft, contextForDraft(clericDraft));
    expect(clericDerived.prof.defenses.light).toBe(2);
    expect(clericDerived.prof.defenses.medium).toBe(2);

    const kineticist = classes.find((entry) => entry.name === "Kineticist")!;
    const gate = kineticist.choiceGroups.find(
      (group) =>
        group.tag === "kineticist-kinetic-gate" && group.sourceFeature?.name === "Kinetic Gate"
    )!;
    const air = gate.options.find((option) => option.name === "Air Gate")!;
    const earth = gate.options.find((option) => option.name === "Earth Gate")!;
    const single = emptyCharacterDraft("Single Gate");
    single.classId = kineticist.id;
    single.level = 1;
    single.keyAbility = "con";
    single.classChoices[gate.key] = [air.id];
    const singleDerived = computeCharacter(single, contextForDraft(single));
    expect(
      singleDerived.validation.some((issue) =>
        /Select an element|Choose 2 options/.test(issue.message)
      )
    ).toBe(false);
    single.classChoices[gate.key] = [air.id, earth.id];
    const dualDerived = computeCharacter(single, contextForDraft(single));
    expect(
      dualDerived.validation.some((issue) =>
        /Select an element|Choose 2 options/.test(issue.message)
      )
    ).toBe(false);
  });

  it("detects unconditional save upgrades from feature text", () => {
    const champion = classes.find((entry) => entry.name === "Champion")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const ranger = classes.find((entry) => entry.name === "Ranger")!;
    const features = [
      champion.features.find((feature) => feature.name === "Divine Will")!,
      champion.features.find((feature) => feature.name === "Sacred Body")!,
      fighter.features.find((feature) => feature.name === "Battle Hardened")!,
      ranger.features.find((feature) => feature.name === "Natural Reflexes")!,
    ].map((feature) => ({ name: feature.name, description: feature.description }));
    expect(saveUpgradesFrom(features)).toEqual({
      fortitude: true,
      reflex: true,
      will: true,
    });
  });

  it("parses intrinsic magic weapon runes and printed shield stats", () => {
    const frostBrand = equipment.find((entry) => entry.name === "Frost Brand")!;
    const acrobatsStaff = equipment.find((entry) => entry.name === "Acrobat's Staff")!;
    const dragonShield = equipment.find((entry) => entry.name === "Dragon Shield")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const draft = emptyCharacterDraft("Rune Fighter");
    draft.classId = fighter.id;
    draft.level = 16;
    draft.keyAbility = "str";
    draft.weaponGroup = "sword";
    draft.equipment = [
      { itemId: frostBrand.id, quantity: 1, equipped: true },
      { itemId: acrobatsStaff.id, quantity: 1, equipped: true },
      { itemId: dragonShield.id, quantity: 1, equipped: true, raised: true },
    ];
    const context = contextForDraft(draft);
    const derived = computeCharacter(draft, context);
    const frostAttack = derived.attacks.find((entry) => entry.name === "Frost Brand")!;
    expect(frostAttack.damageFormula).toMatch(/^3d12/);
    expect(frostAttack.extraDamage.some((entry) => /Frost/.test(entry.label))).toBe(true);
    const acrobatAttack = derived.attacks.find((entry) => entry.name === "Acrobat's Staff")!;
    expect(acrobatAttack.damageFormula).toMatch(/^2d8/);
    expect(derived.shield?.hardness).toBe(8);
    expect(derived.shield?.hp).toBe(84);
  });

  it("stacks status and circumstance initiative bonuses", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const incredibleInitiative = feats.find((entry) => entry.name === "Incredible Initiative")!;
    const staff = equipment.find((entry) => entry.id === "item:uhsVSBF4f3D5oym0")!;
    const draft = emptyCharacterDraft("Initiative Fighter");
    draft.ancestryId = human.id;
    draft.classId = fighter.id;
    draft.level = 3;
    draft.keyAbility = "str";
    draft.feats.general["3"] = incredibleInitiative.id;
    draft.equipment = [{ itemId: staff.id, quantity: 1, equipped: true }];
    const derived = computeCharacter(draft, contextForDraft(draft));
    expect(derived.initiative).toBe(derived.perception + 3);
  });

  it("rejects duplicate non-repeatable feats and cross-ancestry ancestry feats", () => {
    const human = ancestries.find((entry) => entry.name === "Human")!;
    const fighter = classes.find((entry) => entry.name === "Fighter")!;
    const suddenCharge = feats.find((entry) => entry.name === "Sudden Charge")!;
    const elvenWeaponFamiliarity = feats.find(
      (entry) => entry.name === "Elven Weapon Familiarity"
    )!;
    const duplicate = emptyCharacterDraft("Duplicate Fighter");
    duplicate.ancestryId = human.id;
    duplicate.classId = fighter.id;
    duplicate.level = 2;
    duplicate.keyAbility = "str";
    duplicate.feats.class["1"] = suddenCharge.id;
    duplicate.feats.class["2"] = suddenCharge.id;
    const duplicateDerived = computeCharacter(duplicate, contextForDraft(duplicate));
    expect(
      duplicateDerived.validation.some((issue) =>
        /cannot be selected more than once/.test(issue.message)
      )
    ).toBe(true);

    const crossAncestry = emptyCharacterDraft("Human Fighter");
    crossAncestry.ancestryId = human.id;
    crossAncestry.classId = fighter.id;
    crossAncestry.level = 1;
    crossAncestry.keyAbility = "str";
    crossAncestry.feats.ancestry["1"] = elvenWeaponFamiliarity.id;
    const crossDerived = computeCharacter(crossAncestry, contextForDraft(crossAncestry));
    expect(
      crossDerived.validation.some((issue) =>
        /does not have a trait matching your ancestry or heritage/.test(issue.message)
      )
    ).toBe(true);
  });
});
