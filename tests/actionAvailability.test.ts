import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contextForDraft } from "../src/server/compendium";
import { filterAvailableActions } from "../src/shared/actionAvailability";
import { computeCharacter, emptyCharacterDraft } from "../src/shared/rules";
import type { ActionRef, CharacterDraft, ClassData } from "../src/shared/types";

const actions = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "actions.json"), "utf8")
) as ActionRef[];
const classes = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "classes.json"), "utf8")
) as ClassData[];

const actionByName = new Map(actions.map((action) => [action.name, action]));

function baseDraft(className?: string, level = 1): CharacterDraft {
  const draft = emptyCharacterDraft("Availability Test");
  if (className) {
    const classData = classes.find((entry) => entry.name === className)!;
    draft.classId = classData.id;
    draft.level = level;
    draft.keyAbility = classData.keyAbility[0] ?? "str";
  }
  return draft;
}

function selectClassOption(draft: CharacterDraft, optionName: string, index = 0) {
  const classData = classes.find((entry) => entry.id === draft.classId)!;
  const group = classData.choiceGroups[index];
  const option = group.options.find((entry) => entry.name === optionName)!;
  draft.classChoices[group.key] = [option.id];
}

function evaluate(draft: CharacterDraft) {
  const context = contextForDraft(draft);
  const derived = computeCharacter(draft, context);
  const available = filterAvailableActions(actions, draft, derived, context);
  const ids = new Set(available.map((action) => action.id));
  return {
    context,
    derived,
    available,
    ids,
    has: (name: string) => ids.has(actionByName.get(name)!.id),
  };
}

describe("character action availability", () => {
  it("carries pack metadata for every compendium action", () => {
    for (const action of actions) {
      expect(action.pack, action.name).toBeTruthy();
      expect(typeof action.group, action.name).toBe("string");
    }
  });

  it("keeps core actions available to every character", () => {
    const result = evaluate(baseDraft());
    for (const name of ["Stride", "Strike", "Seek", "Balance", "Demoralize", "Aid"]) {
      expect(result.has(name), name).toBe(true);
    }
  });

  it("limits class actions to the character's class", () => {
    const fighter = evaluate(baseDraft("Fighter", 6));
    expect(fighter.has("Reactive Strike")).toBe(true);
    expect(fighter.has("Rage")).toBe(false);
    expect(fighter.has("Hunt Prey")).toBe(false);
    expect(fighter.has("Fling Magic")).toBe(false);

    const barbarian = evaluate(baseDraft("Barbarian"));
    expect(barbarian.has("Rage")).toBe(true);
    expect(barbarian.has("Reactive Strike")).toBe(false);
  });

  it("limits champion reactions to the chosen cause", () => {
    const justice = baseDraft("Champion");
    selectClassOption(justice, "Justice");
    const justiceResult = evaluate(justice);
    expect(justiceResult.has("Retributive Strike")).toBe(true);
    expect(justiceResult.has("Glimpse of Redemption")).toBe(false);
    // "Influence" is a social subsystem action mentioned in the cause text.
    expect(justiceResult.has("Influence")).toBe(false);

    const redemption = baseDraft("Champion");
    selectClassOption(redemption, "Redemption");
    const redemptionResult = evaluate(redemption);
    expect(redemptionResult.has("Glimpse of Redemption")).toBe(true);
    expect(redemptionResult.has("Retributive Strike")).toBe(false);
  });

  it("does not confuse prose with another class's actions", () => {
    const oracle = evaluate(baseDraft("Oracle"));
    expect(oracle.has("Rage")).toBe(false);

    const gunslinger = evaluate(baseDraft("Gunslinger"));
    expect(gunslinger.has("Reload!")).toBe(false);

    const cleric = evaluate(baseDraft("Cleric"));
    expect(cleric.has("Reactive Strike")).toBe(false);
  });

  it("grants a class action at the level its class feature unlocks it", () => {
    const battleCreed = baseDraft("Cleric", 9);
    selectClassOption(battleCreed, "Battle Creed");
    expect(evaluate(battleCreed).has("Reactive Strike")).toBe(true);

    const lowLevel = baseDraft("Cleric", 1);
    selectClassOption(lowLevel, "Battle Creed");
    expect(evaluate(lowLevel).has("Reactive Strike")).toBe(false);

    const warpriest = baseDraft("Cleric", 9);
    selectClassOption(warpriest, "Warpriest");
    expect(evaluate(warpriest).has("Reactive Strike")).toBe(false);
  });

  it("keeps baseline class features that are missing from class entries", () => {
    const alchemist = evaluate(baseDraft("Alchemist"));
    expect(alchemist.has("Quick Alchemy")).toBe(true);
  });

  it("follows thaumaturge implement choices", () => {
    const wand = baseDraft("Thaumaturge", 9);
    selectClassOption(wand, "Wand");
    const withWand = evaluate(wand);
    expect(withWand.has("Fling Magic")).toBe(true);
    expect(withWand.has("Amulet's Abeyance")).toBe(false);

    const amulet = baseDraft("Thaumaturge", 9);
    selectClassOption(amulet, "Amulet");
    const withAmulet = evaluate(amulet);
    expect(withAmulet.has("Amulet's Abeyance")).toBe(true);
    expect(withAmulet.has("Fling Magic")).toBe(false);
    // Glimpse Vulnerability is a baseline thaumaturge action.
    expect(withAmulet.has("Glimpse Vulnerability")).toBe(true);
  });

  it("shows commander tactics only to commanders", () => {
    const commander = evaluate(baseDraft("Commander"));
    expect(commander.has("Alley-Oop")).toBe(true);

    const fighter = evaluate(baseDraft("Fighter"));
    expect(fighter.has("Alley-Oop")).toBe(false);
    // Shift Immanence is an exemplar action filed under the commander pack.
    expect(fighter.has("Shift Immanence")).toBe(false);
    expect(commander.has("Shift Immanence")).toBe(false);
  });

  it("grants exemplar transcendence actions from chosen ikons", () => {
    const bands = baseDraft("Exemplar");
    const classData = classes.find((entry) => entry.id === bands.classId)!;
    const ikonGroup = classData.choiceGroups.find((group) =>
      group.options.some((option) => option.name === "Bands of Imprisonment")
    )!;
    bands.classChoices[ikonGroup.key] = [
      ikonGroup.options.find((option) => option.name === "Bands of Imprisonment")!.id,
      ikonGroup.options.find((option) => option.name === "Barrow's Edge")!.id,
      ikonGroup.options.find((option) => option.name === "Gleaming Blade")!.id,
    ];

    const result = evaluate(bands);
    expect(result.has("Break Free")).toBe(true);
    expect(result.has("Shift Immanence")).toBe(true);
    expect(result.has("Captivating Charm")).toBe(false);
  });

  it("gives summoners their eidolon actions", () => {
    const summoner = baseDraft("Summoner");
    selectClassOption(summoner, "Dragon Eidolon");
    const result = evaluate(summoner);
    expect(result.has("Dragon Breath (Eidolon)")).toBe(true);
    expect(result.has("Manifest Eidolon")).toBe(true);

    expect(evaluate(baseDraft("Fighter")).has("Dragon Breath (Eidolon)")).toBe(false);
  });

  it("distinguishes ancestry actions from heritage-only actions", () => {
    const anadi = baseDraft();
    anadi.ancestryId = "anc:TQEqWqc7BYiadUdY";
    anadi.heritageId = "her:kTlJqhC7ZSE8P8lu";
    expect(evaluate(anadi).has("Anadi Venom")).toBe(true);

    const otherAnadi = baseDraft();
    otherAnadi.ancestryId = "anc:TQEqWqc7BYiadUdY";
    otherAnadi.heritageId = "her:7gGcpQMqnZhBDZLI";
    expect(evaluate(otherAnadi).has("Anadi Venom")).toBe(false);

    const shisk = baseDraft();
    shisk.ancestryId = "anc:x1YinOddgUxwOLqP";
    shisk.heritageId = "her:vDEfNzjLpGJU54cz";
    expect(evaluate(shisk).has("Barbed Quills")).toBe(true);

    const leshy = baseDraft();
    leshy.ancestryId = "anc:cdhgByGG1WtuaK73";
    expect(evaluate(leshy).has("Anchor")).toBe(true);
  });

  it("uses the selected background and owned items", () => {
    const background = baseDraft();
    background.backgroundId = "bg:maxaKunHAOKUrR4q";
    expect(evaluate(background).has("A Quick Glimpse Beyond")).toBe(true);

    const withoutItem = baseDraft();
    expect(evaluate(withoutItem).has("Conduct Energy")).toBe(false);

    const withItem = baseDraft();
    withItem.equipment.push({ itemId: "item:cHCaDiKel0qAIQmC", quantity: 1, equipped: true });
    expect(evaluate(withItem).has("Conduct Energy")).toBe(true);
  });

  it("grants archetype actions when the character has the archetype", () => {
    const acrobat = baseDraft("Fighter");
    acrobat.feats.class["2"] = "feat:aFygWxgSv82WyCsl";
    const result = evaluate(acrobat);
    expect(result.has("Dancing Dodge")).toBe(true);
    expect(result.has("Call Gun")).toBe(false);
  });

  it("shows spell, mythic, and familiar actions only when owned", () => {
    const wizard = baseDraft("Wizard", 15);
    wizard.spells.known.push("spell:qsNeG9KZpODSACMq");
    expect(evaluate(wizard).has("Foresight")).toBe(true);

    const mundane = baseDraft();
    expect(evaluate(mundane).has("Foresight")).toBe(false);
    expect(evaluate(mundane).has("Rewrite Fate")).toBe(false);

    const mythic = baseDraft();
    mythic.level = 2;
    mythic.feats.extras.push("feat:6wxOKT9ApUAZMq1v");
    expect(evaluate(mythic).has("Rewrite Fate")).toBe(true);
    expect(evaluate(mythic).has("Shadow Step")).toBe(false);

    const familiar = baseDraft();
    familiar.companions.push({
      id: "familiar-1",
      name: "Whiskers",
      kind: "familiar",
      level: 1,
      hpCurrent: null,
      hpMax: null,
      ac: null,
      monsterId: null,
      notes: "",
    });
    expect(evaluate(familiar).has("Shadow Step")).toBe(true);
  });
});
